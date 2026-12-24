import copy
from datetime import datetime
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import httpx
import respx

from app.config import Settings
from app.modules.jobs.application.ingestion_sink import JobIngestionSink
from app.modules.jobs.domain.entities.job_entity import FilterDecision, Job, JobPosting, JobStatus
from app.modules.jobs.domain.services.dedupe import DedupeCandidate, select_primary_posting
from app.modules.sources.application.use_cases.scan_source_use_case import ScanSourceUseCase
from app.modules.sources.domain.entities.source_entity import (
    JobSource,
    ProviderKind,
    ScanStatus,
)
import app.modules.sources.infrastructure.providers  # noqa: F401
from app.shared.infrastructure.http_client import OutboundHttpClient
from tests.conftest import FakeClock, FakeUnitOfWork
from tests.unit.test_scan_source_use_case import FakeJobSourceRepository, FakeScanRunRepository

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "providers"


class InMemoryJobRepository:
    """In-memory JobRepository implementing the ingestion subset for fast pipeline tests."""

    def __init__(self) -> None:
        self.postings: dict[UUID, JobPosting] = {}
        self.jobs: dict[UUID, Job] = {}
        self.purged_postings: set[tuple[UUID, str]] = set()

    async def acquire_company_lock(self, company_id: UUID) -> None:
        _ = company_id

    async def get_postings_by_source(
        self, source_id: UUID, external_ids: list[str]
    ) -> dict[str, JobPosting]:
        wanted = set(external_ids)
        return {
            p.external_id: copy.deepcopy(p)
            for p in self.postings.values()
            if p.source_id == source_id and p.external_id in wanted
        }

    async def get_purged_external_ids(
        self, source_id: UUID, external_ids: list[str]
    ) -> set[str]:
        wanted = set(external_ids)
        return {
            ext_id
            for sid, ext_id in self.purged_postings
            if sid == source_id and ext_id in wanted
        }

    async def prune_purged_postings(
        self, source_id: UUID, seen_external_ids: set[str]
    ) -> int:
        to_remove = {
            (sid, ext_id)
            for sid, ext_id in self.purged_postings
            if sid == source_id and ext_id not in seen_external_ids
        }
        self.purged_postings -= to_remove
        return len(to_remove)

    async def create_posting(self, posting: JobPosting) -> JobPosting:
        stored = copy.deepcopy(posting)
        self.postings[stored.id] = stored
        return copy.deepcopy(stored)

    async def update_posting(self, posting: JobPosting) -> JobPosting:
        stored = copy.deepcopy(posting)
        self.postings[stored.id] = stored
        return copy.deepcopy(stored)

    async def touch_postings_last_seen(self, posting_ids: list[UUID], now: datetime) -> None:
        for pid in posting_ids:
            if pid in self.postings:
                self.postings[pid].last_seen_at = now
                self.postings[pid].missed_scans = 0

    async def handle_missing_postings(
        self,
        source_id: UUID,
        seen_external_ids: set[str],
        *,
        closure_missed_scans: int,
        now: datetime,
    ) -> tuple[int, list[UUID]]:
        closed = 0
        affected: set[UUID] = set()
        for posting in self.postings.values():
            if (
                posting.source_id == source_id
                and posting.status == JobStatus.OPEN
                and posting.external_id not in seen_external_ids
            ):
                posting.missed_scans += 1
                if posting.missed_scans >= closure_missed_scans:
                    posting.status = JobStatus.CLOSED
                    posting.closed_at = now
                    closed += 1
                    if posting.canonical_job_id is not None:
                        affected.add(posting.canonical_job_id)
        return closed, sorted(affected)

    async def load_dedupe_candidates(
        self,
        *,
        company_id: UUID | None,
        source_id: UUID,
        url_normalized: str,
        requisition_id: str | None,
        title_normalized: str,
        seniority: str | None = None,
        employment_type: str | None = None,
        fuzzy_title_threshold: float = 92.0,
        filter_by_seniority: bool = False,
    ) -> list[DedupeCandidate]:
        _ = (
            source_id,
            url_normalized,
            requisition_id,
            title_normalized,
            seniority,
            employment_type,
            fuzzy_title_threshold,
            filter_by_seniority,
        )
        candidates: list[DedupeCandidate] = []
        for job in self.jobs.values():
            if company_id is not None and job.company_id != company_id:
                continue
            linked = [p for p in self.postings.values() if p.canonical_job_id == job.id]
            if not linked:
                continue
            primary = select_primary_posting(linked)
            req_ids = frozenset(p.requisition_id for p in linked if p.requisition_id)
            urls = frozenset(p.url_normalized for p in linked if p.url_normalized)
            linked_tuples = tuple(
                (
                    p.source_id,
                    p.external_id,
                    frozenset(
                        str(loc["location_key"])
                        for loc in p.locations_parsed
                        if isinstance(loc, dict) and loc.get("location_key")
                    ),
                )
                for p in linked
            )
            candidates.append(
                DedupeCandidate(
                    job_id=job.id,
                    status=job.status,
                    title_normalized=job.title_normalized,
                    seniority=job.seniority,
                    employment_type=job.employment_type,
                    location_keys=frozenset(job.location_keys),
                    requisition_ids=req_ids,
                    urls_normalized=urls,
                    primary_description_text=primary.description_text,
                    linked_postings=linked_tuples,
                )
            )
        return candidates

    async def get_blocked_job_ids(self, posting_id: UUID) -> set[UUID]:
        _ = posting_id
        return set()

    async def create_job(self, job: Job) -> Job:
        stored = copy.deepcopy(job)
        self.jobs[stored.id] = stored
        return copy.deepcopy(stored)

    async def link_posting_to_job(self, posting_id: UUID, job_id: UUID) -> None:
        self.postings[posting_id].canonical_job_id = job_id

    async def mark_job_repost(self, job_id: UUID) -> None:
        self.jobs[job_id].is_repost = True

    async def sync_canonical_job(self, job_id: UUID, now: datetime) -> Job | None:
        job = self.jobs.get(job_id)
        if job is None:
            return None
        linked = [p for p in self.postings.values() if p.canonical_job_id == job_id]
        if not linked:
            return job
        primary = select_primary_posting(linked)
        job.primary_posting_id = primary.id
        job.title = primary.title
        job.title_normalized = primary.title_normalized
        job.work_mode = primary.work_mode
        job.employment_type = primary.employment_type
        job.posting_count = len(linked)
        job.status = (
            JobStatus.OPEN if any(p.status == JobStatus.OPEN for p in linked) else JobStatus.CLOSED
        )
        job.closed_at = None if job.status == JobStatus.OPEN else now
        job.updated_at = now
        return copy.deepcopy(job)

    async def get_job_by_id(self, job_id: UUID) -> Job | None:
        j = self.jobs.get(job_id)
        return copy.deepcopy(j) if j is not None else None

    async def get_posting_by_id(self, posting_id: UUID) -> JobPosting | None:
        p = self.postings.get(posting_id)
        return copy.deepcopy(p) if p is not None else None

    async def update_job_filter_decision(self, job_id: UUID, decision: FilterDecision) -> None:
        self.jobs[job_id].filter_decision = decision

    async def delete_rejected_jobs(
        self, *, status: JobStatus | None = None, now: datetime | None = None
    ) -> tuple[int, int]:
        _ = now
        target_ids = {
            j.id
            for j in self.jobs.values()
            if j.filter_decision == FilterDecision.REJECTED
            and (status is None or j.status == status)
        }
        posting_ids: list[UUID] = []
        for p in self.postings.values():
            if p.canonical_job_id in target_ids:
                if p.status == JobStatus.OPEN:
                    self.purged_postings.add((p.source_id, p.external_id))
                posting_ids.append(p.id)
        for pid in posting_ids:
            self.postings.pop(pid, None)
        for jid in target_ids:
            self.jobs.pop(jid, None)
        return len(target_ids), len(posting_ids)

    def __getattr__(self, name: str) -> Any:
        raise NotImplementedError(name)


@respx.mock
async def test_all_five_new_providers_ingest_idempotently_update_expire_and_dedupe(
    test_settings: Settings,
    fake_clock: FakeClock,
    fake_uow: FakeUnitOfWork,
) -> None:
    shared_company_id = uuid4()

    src_workable = JobSource(
        company_id=shared_company_id,
        provider_kind=ProviderKind.WORKABLE,
        provider_key="acme-cloud",
        display_name="Acme Workable",
        config={"account_slug": "acme-cloud"},
    )
    src_recruitee = JobSource(
        company_id=shared_company_id,
        provider_kind=ProviderKind.RECRUITEE,
        provider_key="acme-cloud",
        display_name="Acme Recruitee",
        config={"subdomain": "acme-cloud"},
    )
    src_teamtailor = JobSource(
        company_id=uuid4(),
        provider_kind=ProviderKind.TEAMTAILOR,
        provider_key="fjord",
        display_name="Fjord Teamtailor",
        config={"company_slug": "fjord"},
    )
    src_sr = JobSource(
        company_id=uuid4(),
        provider_kind=ProviderKind.SMARTRECRUITERS,
        provider_key="globalretail",
        display_name="GlobalRetail SR",
        config={"company_identifier": "GlobalRetail"},
    )
    src_personio = JobSource(
        company_id=uuid4(),
        provider_kind=ProviderKind.PERSONIO,
        provider_key="alpentech:en",
        display_name="AlpenTech Personio",
        config={"company_slug": "alpentech", "domain": "de", "language": "en"},
    )
    src_broken = JobSource(
        company_id=uuid4(),
        provider_kind=ProviderKind.PERSONIO,
        provider_key="broken",
        display_name="Broken Personio",
        config={"company_slug": "broken", "domain": "de"},
    )

    source_repo = FakeJobSourceRepository(
        [src_workable, src_recruitee, src_teamtailor, src_sr, src_personio, src_broken]
    )
    run_repo = FakeScanRunRepository()
    job_repo = InMemoryJobRepository()
    sink = JobIngestionSink(job_repo=job_repo, settings=test_settings, clock=fake_clock)
    http_client = OutboundHttpClient(max_retries=0)

    # Workable & Recruitee both post the exact same "Senior Backend Engineer" in Berlin for shared_company_id
    respx.get("https://apply.workable.com/api/v1/widget/accounts/acme-cloud").mock(
        return_value=httpx.Response(
            200,
            text=(FIXTURES / "workable_jobs.json").read_text(encoding="utf-8"),
        )
    )
    respx.get("https://acme-cloud.recruitee.com/api/offers/").mock(
        return_value=httpx.Response(
            200,
            json={
                "offers": [
                    {
                        "id": 5001,
                        "slug": "senior-backend-engineer",
                        "title": "Senior Backend Engineer",
                        "status": "published",
                        "city": "Berlin",
                        "country": "Germany",
                        "country_code": "DE",
                        "remote": True,
                        "employment_type_code": "full_time",
                        "careers_url": "https://acme-cloud.recruitee.com/o/senior-backend-engineer",
                        "description": "<p>Build distributed Python &amp; PostgreSQL systems.</p>",
                    }
                ]
            },
        )
    )
    respx.get("https://fjord.teamtailor.com/jobs.rss").mock(
        return_value=httpx.Response(
            200, text=(FIXTURES / "teamtailor_jobs.rss").read_text(encoding="utf-8")
        )
    )
    respx.get("https://api.smartrecruiters.com/v1/companies/GlobalRetail/postings").mock(
        return_value=httpx.Response(
            200, text=(FIXTURES / "smartrecruiters_list.json").read_text(encoding="utf-8")
        )
    )
    respx.get(
        "https://api.smartrecruiters.com/v1/companies/GlobalRetail/postings/744000012345"
    ).mock(
        return_value=httpx.Response(
            200, text=(FIXTURES / "smartrecruiters_detail.json").read_text(encoding="utf-8")
        )
    )
    respx.get("https://alpentech.jobs.personio.de/xml").mock(
        return_value=httpx.Response(
            200,
            text=(FIXTURES / "personio_jobs.xml").read_text(encoding="utf-8"),
            headers={"Content-Type": "application/xml"},
        )
    )
    respx.get("https://broken.jobs.personio.de/xml").mock(
        return_value=httpx.Response(404, text="Disabled")
    )

    uc = ScanSourceUseCase(
        source_repo=source_repo,
        scan_run_repo=run_repo,
        http_client=http_client,
        uow=fake_uow,
        settings=test_settings,
        sink=sink,
        clock=fake_clock,
    )

    try:
        # 1. Broken company fails cleanly without impacting any other company
        failed_run = await uc.execute(src_broken.id)
        assert failed_run is not None
        assert failed_run.status == ScanStatus.FAILED
        assert failed_run.error_type == "ProviderHttpError"

        # 2. Scan all 5 valid sources
        r_workable = await uc.execute(src_workable.id)
        r_recruitee = await uc.execute(src_recruitee.id)
        r_teamtailor = await uc.execute(src_teamtailor.id)
        r_sr = await uc.execute(src_sr.id)
        r_personio = await uc.execute(src_personio.id)

        assert (
            r_workable
            and r_workable.status == ScanStatus.SUCCEEDED
            and r_workable.postings_new == 2
        )
        assert (
            r_recruitee
            and r_recruitee.status == ScanStatus.SUCCEEDED
            and r_recruitee.postings_new == 1
        )
        assert (
            r_teamtailor
            and r_teamtailor.status == ScanStatus.SUCCEEDED
            and r_teamtailor.postings_new == 2
        )
        assert r_sr and r_sr.status == ScanStatus.SUCCEEDED and r_sr.postings_new == 1
        assert (
            r_personio
            and r_personio.status == ScanStatus.SUCCEEDED
            and r_personio.postings_new == 3
        )

        # Cross-source dedupe: Workable + Recruitee Senior Backend Engineer merged into 1 canonical job
        shared_jobs = [j for j in job_repo.jobs.values() if j.company_id == shared_company_id]
        assert len(shared_jobs) == 2  # Senior Backend Engineer (merged!) + Product Designer
        merged_backend = next(j for j in shared_jobs if "Backend" in j.title)
        assert merged_backend.posting_count == 2

        # 3. Idempotency: re-running Personio produces 0 new, 0 updated, 0 closed
        fake_clock.advance(hours=1)
        r_personio_repeat = await uc.execute(src_personio.id)
        assert r_personio_repeat is not None
        assert (
            r_personio_repeat.postings_seen,
            r_personio_repeat.postings_new,
            r_personio_repeat.postings_updated,
            r_personio_repeat.postings_closed,
        ) == (3, 0, 0, 0)

        # 4. Listing update + expiration lifecycle on Personio
        updated_xml = """<?xml version="1.0" encoding="UTF-8"?>
        <workzag-jobs>
          <position>
            <id>2800938</id>
            <office>Berlin</office>
            <name>Senior Backend Engineer (m/f/d)</name>
            <jobDescriptions>
              <jobDescription>
                <name>Updated tasks</name>
                <value><![CDATA[<p>Updated description content.</p>]]></value>
              </jobDescription>
            </jobDescriptions>
            <employmentType>permanent</employmentType>
            <schedule>full-time</schedule>
          </position>
        </workzag-jobs>"""
        respx.get("https://alpentech.jobs.personio.de/xml").mock(
            return_value=httpx.Response(
                200, text=updated_xml, headers={"Content-Type": "application/xml"}
            )
        )

        # First scan with 2 missing positions: 1 updated, 0 closed (missed_scans == 1 < 2)
        fake_clock.advance(hours=1)
        r_upd = await uc.execute(src_personio.id)
        assert r_upd is not None
        assert r_upd.postings_updated == 1
        assert r_upd.postings_closed == 0

        # Second scan with 2 still missing -> both close (missed_scans == 2)
        fake_clock.advance(hours=1)
        r_close = await uc.execute(src_personio.id)
        assert r_close is not None
        assert r_close.postings_updated == 0
        assert r_close.postings_closed == 2

        # 5. Incomplete / failed provider response later must NOT corrupt existing postings
        respx.get("https://alpentech.jobs.personio.de/xml").mock(
            return_value=httpx.Response(503, text="Upstream error")
        )
        fake_clock.advance(hours=1)
        r_fail_after = await uc.execute(src_personio.id)
        assert r_fail_after is not None
        assert r_fail_after.status == ScanStatus.FAILED
        still_open = [
            p
            for p in job_repo.postings.values()
            if p.source_id == src_personio.id and p.external_id == "2800938"
        ]
        assert len(still_open) == 1
        assert still_open[0].status == JobStatus.OPEN
        assert "Updated description content." in still_open[0].description_text
    finally:
        await http_client.aclose()


@respx.mock
async def test_purged_rejected_postings_are_skipped_on_rescan_and_pruned_when_removed(
    test_settings: Settings,
    fake_clock: FakeClock,
    fake_uow: FakeUnitOfWork,
) -> None:
    src = JobSource(
        company_id=uuid4(),
        provider_kind=ProviderKind.PERSONIO,
        provider_key="tombstone-co:en",
        display_name="Tombstone Co Personio",
        config={"company_slug": "tombstone-co", "domain": "de", "language": "en"},
    )
    source_repo = FakeJobSourceRepository([src])
    run_repo = FakeScanRunRepository()
    job_repo = InMemoryJobRepository()
    sink = JobIngestionSink(job_repo=job_repo, settings=test_settings, clock=fake_clock)
    http_client = OutboundHttpClient(max_retries=0)

    xml_two_jobs = """<?xml version="1.0" encoding="UTF-8"?>
    <workzag-jobs>
      <position>
        <id>101</id>
        <office>Berlin</office>
        <name>Backend Engineer</name>
        <jobDescriptions>
          <jobDescription><name>Role</name><value><![CDATA[<p>Python APIs</p>]]></value></jobDescription>
        </jobDescriptions>
      </position>
      <position>
        <id>102</id>
        <office>Berlin</office>
        <name>Staff Accountant</name>
        <jobDescriptions>
          <jobDescription><name>Role</name><value><![CDATA[<p>Accounting</p>]]></value></jobDescription>
        </jobDescriptions>
      </position>
    </workzag-jobs>"""

    xml_one_job = """<?xml version="1.0" encoding="UTF-8"?>
    <workzag-jobs>
      <position>
        <id>101</id>
        <office>Berlin</office>
        <name>Backend Engineer</name>
        <jobDescriptions>
          <jobDescription><name>Role</name><value><![CDATA[<p>Python APIs</p>]]></value></jobDescription>
        </jobDescriptions>
      </position>
    </workzag-jobs>"""

    try:
        respx.get("https://tombstone-co.jobs.personio.de/xml").mock(
            return_value=httpx.Response(
                200, text=xml_two_jobs, headers={"Content-Type": "application/xml"}
            )
        )
        uc = ScanSourceUseCase(
            source_repo=source_repo,
            scan_run_repo=run_repo,
            uow=fake_uow,
            http_client=http_client,
            settings=test_settings,
            clock=fake_clock,
            sink=sink,
        )

        # 1. Initial scan ingests both jobs
        r1 = await uc.execute(src.id)
        assert r1 is not None and r1.postings_new == 2
        assert len(job_repo.jobs) == 2

        # 2. Reject "Staff Accountant" (external_id="102") and delete rejected jobs
        accountant_job = next(j for j in job_repo.jobs.values() if j.title == "Staff Accountant")
        await job_repo.update_job_filter_decision(accountant_job.id, FilterDecision.REJECTED)
        deleted_jobs, deleted_postings = await job_repo.delete_rejected_jobs()
        assert (deleted_jobs, deleted_postings) == (1, 1)
        assert (src.id, "102") in job_repo.purged_postings
        assert len(job_repo.jobs) == 1

        # 3. Re-scanning the exact same board skips the purged posting (does not treat it as new)
        fake_clock.advance(hours=1)
        r2 = await uc.execute(src.id)
        assert r2 is not None
        assert (r2.postings_seen, r2.postings_new, r2.postings_updated) == (2, 0, 0)
        assert len(job_repo.jobs) == 1
        assert all(j.title != "Staff Accountant" for j in job_repo.jobs.values())
        assert (src.id, "102") in job_repo.purged_postings

        # 4. Once the rejected role disappears from a complete scan, its tombstone is auto-pruned
        respx.get("https://tombstone-co.jobs.personio.de/xml").mock(
            return_value=httpx.Response(
                200, text=xml_one_job, headers={"Content-Type": "application/xml"}
            )
        )
        fake_clock.advance(hours=1)
        r3 = await uc.execute(src.id)
        assert r3 is not None
        assert (r3.postings_seen, r3.postings_new) == (1, 0)
        assert (src.id, "102") not in job_repo.purged_postings
    finally:
        await http_client.aclose()

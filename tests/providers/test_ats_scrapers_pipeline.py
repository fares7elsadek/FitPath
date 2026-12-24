from uuid import uuid4

import httpx
import respx

from app.config import Settings
from app.modules.jobs.application.ingestion_sink import JobIngestionSink
from app.modules.jobs.domain.entities.job_entity import JobStatus
from app.modules.sources.application.use_cases.scan_source_use_case import ScanSourceUseCase
from app.modules.sources.domain.entities.source_entity import (
    JobSource,
    ProviderKind,
    ScanStatus,
)
import app.modules.sources.infrastructure.providers  # noqa: F401
from app.shared.infrastructure.http_client import OutboundHttpClient
from tests.conftest import FakeClock, FakeUnitOfWork
from tests.providers.test_ingestion_pipeline import InMemoryJobRepository
from tests.unit.test_scan_source_use_case import FakeJobSourceRepository, FakeScanRunRepository


@respx.mock
async def test_ats_scrapers_providers_enter_same_ingestion_pipeline_and_dedupe_with_native(
    test_settings: Settings,
    fake_clock: FakeClock,
    fake_uow: FakeUnitOfWork,
) -> None:
    shared_company_id = uuid4()

    native_gh = JobSource(
        company_id=shared_company_id,
        provider_kind=ProviderKind.GREENHOUSE,
        provider_key="acme-shared",
        display_name="Acme Greenhouse",
        config={"board_token": "acme-shared"},
    )
    pinpoint_src = JobSource(
        company_id=shared_company_id,
        provider_kind=ProviderKind.PINPOINT,
        provider_key="acme-shared",
        display_name="Acme Pinpoint",
        config={"target": "acme-shared"},
    )
    bamboohr_src = JobSource(
        company_id=uuid4(),
        provider_kind=ProviderKind.BAMBOOHR,
        provider_key="nordic-bio",
        display_name="Nordic Bio BambooHR",
        config={"target": "nordic-bio"},
    )
    broken_pinpoint = JobSource(
        company_id=uuid4(),
        provider_kind=ProviderKind.PINPOINT,
        provider_key="missing-co",
        display_name="Missing Co Pinpoint",
        config={"target": "missing-co"},
    )

    source_repo = FakeJobSourceRepository(
        [native_gh, pinpoint_src, bamboohr_src, broken_pinpoint]
    )
    run_repo = FakeScanRunRepository()
    job_repo = InMemoryJobRepository()
    sink = JobIngestionSink(job_repo=job_repo, settings=test_settings, clock=fake_clock)
    http_client = OutboundHttpClient(
        max_retries=0,
        resolver=lambda _: ["93.184.216.34"],
    )

    # Native Greenhouse and ats-scrapers Pinpoint both list "Senior Backend Engineer" in Berlin
    respx.get("https://boards-api.greenhouse.io/v1/boards/acme-shared/jobs").mock(
        return_value=httpx.Response(
            200,
            json={
                "jobs": [
                    {
                        "id": 9001,
                        "title": "Senior Backend Engineer",
                        "absolute_url": "https://boards.greenhouse.io/acme-shared/jobs/9001",
                        "location": {"name": "Berlin, Germany"},
                        "content": "<p>Build distributed Python services.</p>",
                        "requisition_id": "ENG-42",
                    }
                ]
            },
        )
    )
    respx.get("https://acme-shared.pinpointhq.com/postings.json").mock(
        return_value=httpx.Response(
            200,
            json={
                "data": [
                    {
                        "id": "pp-100",
                        "title": "Senior Backend Engineer",
                        "url": "https://acme-shared.pinpointhq.com/en/postings/pp-100",
                        "location": {"city": "Berlin", "country": "Germany"},
                        "employment_type": "full_time",
                        "description": "<p>Build distributed Python services and APIs.</p>",
                        "job": {"requisition_id": "ENG-42", "department": {"name": "Engineering"}},
                    },
                    {
                        "id": "pp-101",
                        "title": "Data Platform Engineer",
                        "url": "https://acme-shared.pinpointhq.com/en/postings/pp-101",
                        "location": {"city": "Amsterdam", "country": "Netherlands"},
                        "workplace_type": "remote",
                        "employment_type": "full_time",
                        "description": "<p>Own analytics pipelines.</p>",
                    },
                ]
            },
        )
    )
    respx.get("https://nordic-bio.bamboohr.com/jobs/embed2.php").mock(
        return_value=httpx.Response(
            200,
            text="""
            <ul>
              <li id="bhrDepartmentID_1" class="BambooHR-ATS-Department-Item">
                <div id="department_1" class="BambooHR-ATS-Department-Header">Science</div>
                <ul class="BambooHR-ATS-Jobs-List">
                  <li id="bhrPositionID_55" class="BambooHR-ATS-Jobs-Item">
                    <a href="//nordic-bio.bamboohr.com/careers/55">Bioinformatics Engineer</a>
                    <span class="BambooHR-ATS-Location">Stockholm, Sweden</span>
                  </li>
                </ul>
              </li>
            </ul>
            """,
        )
    )
    respx.get("https://nordic-bio.bamboohr.com/careers/55/detail").mock(
        return_value=httpx.Response(
            200,
            json={
                "result": {
                    "jobOpening": {
                        "jobOpeningName": "Bioinformatics Engineer",
                        "departmentLabel": "Science",
                        "employmentStatusLabel": "Full-Time",
                        "description": "<p>Analyze genomic datasets in Python.</p>",
                        "location": {"city": "Stockholm", "country": "Sweden"},
                        "locationType": "2",
                    }
                }
            },
        )
    )
    respx.get("https://missing-co.pinpointhq.com/postings.json").mock(
        return_value=httpx.Response(404, text="Not Found")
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
        # 1. Broken ats-scrapers source fails cleanly without impacting other sources
        r_broken = await uc.execute(broken_pinpoint.id)
        assert r_broken is not None
        assert r_broken.status == ScanStatus.FAILED
        assert r_broken.error_type == "ProviderHttpError"

        # 2. Scan native Greenhouse + ats-scrapers Pinpoint + ats-scrapers BambooHR
        r_gh = await uc.execute(native_gh.id)
        r_pp = await uc.execute(pinpoint_src.id)
        r_bhr = await uc.execute(bamboohr_src.id)

        assert r_gh and r_gh.status == ScanStatus.SUCCEEDED and r_gh.postings_new == 1
        assert r_pp and r_pp.status == ScanStatus.SUCCEEDED and r_pp.postings_new == 2
        assert r_pp.http_requests == 1
        assert r_bhr and r_bhr.status == ScanStatus.SUCCEEDED and r_bhr.postings_new == 1
        assert r_bhr.http_requests == 2  # widget listing + detail fetch

        # Cross-source dedupe merged Greenhouse + Pinpoint Senior Backend Engineer into 1 Job
        shared_jobs = [j for j in job_repo.jobs.values() if j.company_id == shared_company_id]
        assert len(shared_jobs) == 2
        backend_job = next(j for j in shared_jobs if "Backend" in j.title)
        assert backend_job.posting_count == 2

        # 3. Idempotent re-scan of Pinpoint produces 0 new, 0 updated, 0 closed
        fake_clock.advance(hours=1)
        r_pp_repeat = await uc.execute(pinpoint_src.id)
        assert r_pp_repeat is not None
        assert (
            r_pp_repeat.postings_seen,
            r_pp_repeat.postings_new,
            r_pp_repeat.postings_updated,
            r_pp_repeat.postings_closed,
        ) == (2, 0, 0, 0)

        # 4. Expiration lifecycle: remove pp-101 across 2 scans -> closed on 2nd missed scan
        respx.get("https://acme-shared.pinpointhq.com/postings.json").mock(
            return_value=httpx.Response(
                200,
                json={
                    "data": [
                        {
                            "id": "pp-100",
                            "title": "Senior Backend Engineer",
                            "url": "https://acme-shared.pinpointhq.com/en/postings/pp-100",
                            "location": {"city": "Berlin", "country": "Germany"},
                            "employment_type": "full_time",
                            "description": "<p>Build distributed Python services and APIs.</p>",
                        }
                    ]
                },
            )
        )
        fake_clock.advance(hours=1)
        r_miss1 = await uc.execute(pinpoint_src.id)
        assert r_miss1 and r_miss1.postings_closed == 0

        fake_clock.advance(hours=1)
        r_miss2 = await uc.execute(pinpoint_src.id)
        assert r_miss2 and r_miss2.postings_closed == 1

        closed_posting = next(
            p
            for p in job_repo.postings.values()
            if p.source_id == pinpoint_src.id and p.external_id == "pp-101"
        )
        assert closed_posting.status == JobStatus.CLOSED
    finally:
        await http_client.aclose()

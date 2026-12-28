from collections.abc import AsyncIterator
from datetime import UTC, datetime
from uuid import UUID, uuid4

import httpx
from httpx import ASGITransport
import pytest

from app.config import Settings
from app.main import create_app
from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.domain.entities.user_entity import User
from app.modules.filtering.domain.entities.filter_entity import (
    AIEvaluationBatchLog,
    AIModelDataClass,
    FilterProfile,
    JobAIEvaluation,
    JobDecisionOverride,
    JobFilterEvaluation,
)
from app.modules.filtering.domain.enums.AIProvider import AIProvider
from app.modules.filtering.domain.services.ai_prompt_builder import AI_PROMPT_VERSION
from app.modules.filtering.infrastructure.dependencies.infrastructure_dependencies import (
    get_filter_repository,
    get_filtering_queue,
)
from app.modules.jobs.domain.entities.job_entity import (
    FilterDecision,
    Job,
    JobPosting,
    JobStatus,
)
from app.modules.jobs.domain.repository.job_repository import (
    JobDetailRow,
    JobEvaluationInput,
    JobListFilters,
    JobListRow,
    JobStatsData,
    LinkedPostingRow,
)
from app.modules.jobs.infrastructure.dependencies.infrastructure_dependencies import (
    get_job_repository,
)
from app.shared.domain.exceptions import DuplicateException, NotFoundException
from app.shared.domain.pagination import Page, PageParams
from app.shared.infrastructure.encryption import SecretEncryptionService
from app.shared.infrastructure.uow import get_uow
from tests.conftest import FakeClock, FakeUnitOfWork


class FakeFilteringQueue:
    def __init__(self) -> None:
        self.evaluated: list[list[UUID]] = []
        self.reevaluated: list[UUID] = []
        self.ai_evaluated: list[UUID] = []

    async def enqueue_evaluate_jobs(self, job_ids: list[UUID]) -> bool:
        self.evaluated.append(list(job_ids))
        return True

    async def enqueue_reevaluate_all(self, user_id: UUID) -> bool:
        self.reevaluated.append(user_id)
        return True

    async def enqueue_ai_evaluate_pending(self, user_id: UUID) -> bool:
        self.ai_evaluated.append(user_id)
        return True


class FakeFilterRepository:
    def __init__(self) -> None:
        self.profiles: dict[UUID, FilterProfile] = {}
        self.evaluations: dict[UUID, JobFilterEvaluation] = {}
        self.overrides: dict[UUID, JobDecisionOverride] = {}
        self.ai_evaluations: dict[UUID, JobAIEvaluation] = {}
        self.ai_batches: list[AIEvaluationBatchLog] = []
        self.ai_active_users: set[UUID] = set()
        self.ai_models: dict[UUID, AIModelDataClass] = {}

    async def get_profile_by_user_id(self, user_id: UUID) -> FilterProfile | None:
        return self.profiles.get(user_id)

    async def get_or_create_profile(self, user_id: UUID) -> FilterProfile:
        if user_id not in self.profiles:
            self.profiles[user_id] = FilterProfile(user_id=user_id)
        return self.profiles[user_id]

    async def update_profile(self, profile: FilterProfile) -> FilterProfile:
        self.profiles[profile.user_id] = profile
        return profile

    async def list_all_profiles(self) -> list[FilterProfile]:
        return list(self.profiles.values())

    async def upsert_evaluation(
        self, evaluation: JobFilterEvaluation
    ) -> JobFilterEvaluation:
        self.evaluations[evaluation.job_id] = evaluation
        return evaluation

    async def get_evaluation(self, job_id: UUID) -> JobFilterEvaluation | None:
        return self.evaluations.get(job_id)

    async def get_evaluations_for_jobs(
        self, job_ids: list[UUID]
    ) -> dict[UUID, JobFilterEvaluation]:
        return {jid: self.evaluations[jid] for jid in job_ids if jid in self.evaluations}

    async def get_override(self, job_id: UUID) -> JobDecisionOverride | None:
        return self.overrides.get(job_id)

    async def get_overrides_for_jobs(
        self, job_ids: list[UUID]
    ) -> dict[UUID, JobDecisionOverride]:
        return {jid: self.overrides[jid] for jid in job_ids if jid in self.overrides}

    async def upsert_override(
        self, override: JobDecisionOverride
    ) -> JobDecisionOverride:
        self.overrides[override.job_id] = override
        return override

    async def delete_override(self, job_id: UUID) -> bool:
        return self.overrides.pop(job_id, None) is not None

    async def upsert_ai_evaluations(self, evaluations: list[JobAIEvaluation]) -> None:
        for ev in evaluations:
            self.ai_evaluations[ev.job_id] = ev

    async def get_ai_evaluation(self, job_id: UUID) -> JobAIEvaluation | None:
        return self.ai_evaluations.get(job_id)

    async def get_ai_evaluations_for_jobs(
        self, job_ids: list[UUID]
    ) -> dict[UUID, JobAIEvaluation]:
        return {jid: self.ai_evaluations[jid] for jid in job_ids if jid in self.ai_evaluations}

    async def record_ai_batch(self, log: AIEvaluationBatchLog) -> None:
        self.ai_batches.append(log)

    async def count_ai_batches_since(
        self, since: datetime, user_id: UUID, model_id: UUID
    ) -> int:
        return sum(
            1
            for b in self.ai_batches
            if b.user_id == user_id
            and b.model_id == model_id
            and b.created_at >= since
        )

    async def count_ai_batches_by_model_since(
        self, user_id: UUID, since: datetime
    ) -> dict[UUID, int]:
        counts: dict[UUID, int] = {}
        for b in self.ai_batches:
            if b.user_id == user_id and b.created_at >= since:
                counts[b.model_id] = counts.get(b.model_id, 0) + 1
        return counts

    async def get_latest_ai_batch(self, user_id: UUID) -> AIEvaluationBatchLog | None:
        user_batches = [b for b in self.ai_batches if b.user_id == user_id]
        if not user_batches:
            return None
        return max(user_batches, key=lambda b: b.created_at)

    async def is_ai_evaluation_active(self, user_id: UUID) -> bool:
        return user_id in self.ai_active_users

    async def get_ai_model(
        self,
        user_id: UUID,
        since: datetime,
        *,
        exclude_model_ids: set[UUID] | None = None,
    ) -> AIModelDataClass | None:
        excluded = exclude_model_ids or set()
        usage = await self.count_ai_batches_by_model_since(user_id=user_id, since=since)
        candidates = [
            m
            for m in self.ai_models.values()
            if m.user_id == user_id
            and m.enabled
            and m.id not in excluded
            and usage.get(m.id, 0) < m.max_requests_per_day
        ]
        if not candidates:
            return None
        candidates.sort(key=lambda m: (m.priority, str(m.id)))
        return candidates[0]

    async def list_ai_models(self, user_id: UUID) -> list[AIModelDataClass]:
        models = [m for m in self.ai_models.values() if m.user_id == user_id]
        models.sort(key=lambda m: (m.priority, m.created_at, str(m.id)))
        return models

    async def get_ai_model_by_id(
        self, user_id: UUID, model_id: UUID
    ) -> AIModelDataClass | None:
        m = self.ai_models.get(model_id)
        if m is None or m.user_id != user_id:
            return None
        return m

    async def create_ai_model(self, ai_model: AIModelDataClass) -> AIModelDataClass:
        for existing in self.ai_models.values():
            if (
                existing.user_id == ai_model.user_id
                and existing.agent_name == ai_model.agent_name
                and existing.priority == ai_model.priority
            ):
                raise DuplicateException(
                    "AI model priority",
                    f"{ai_model.agent_name} priority {ai_model.priority}",
                )
        self.ai_models[ai_model.id] = ai_model
        return ai_model

    async def update_ai_model(self, ai_model: AIModelDataClass) -> AIModelDataClass:
        if ai_model.id not in self.ai_models:
            raise NotFoundException("AI model", ai_model.id)
        for existing in self.ai_models.values():
            if (
                existing.id != ai_model.id
                and existing.user_id == ai_model.user_id
                and existing.agent_name == ai_model.agent_name
                and existing.priority == ai_model.priority
            ):
                raise DuplicateException(
                    "AI model priority",
                    f"{ai_model.agent_name} priority {ai_model.priority}",
                )
        self.ai_models[ai_model.id] = ai_model
        return ai_model

    async def delete_ai_model(self, user_id: UUID, model_id: UUID) -> bool:
        m = self.ai_models.get(model_id)
        if m is None or m.user_id != user_id:
            return False
        del self.ai_models[model_id]
        return True


class FakeJobRepository:
    def __init__(self, filter_repo: FakeFilterRepository) -> None:
        self.jobs: dict[UUID, Job] = {}
        self.postings: dict[UUID, JobPosting] = {}
        self.applied_job_ids: set[UUID] = set()
        self.filter_repo = filter_repo

    def seed_job(
        self,
        *,
        title: str,
        work_mode: str = "remote",
        countries: list[str] | None = None,
        description_text: str = "Requirements:\n1+ years Python and FastAPI.",
        decision: FilterDecision = FilterDecision.RELEVANT,
        status: JobStatus = JobStatus.OPEN,
        extra_postings: int = 0,
    ) -> tuple[Job, list[JobPosting]]:
        now = datetime(2026, 12, 22, 10, 0, tzinfo=UTC)
        job_id = uuid4()
        p_list: list[JobPosting] = []
        for idx in range(1 + extra_postings):
            p = JobPosting(
                source_id=uuid4(),
                external_id=f"ext-{idx}-{job_id.hex[:6]}",
                canonical_job_id=job_id,
                title=title,
                title_normalized=title.lower(),
                locations_parsed=(
                    [{"location_key": "remote:GLOBAL", "is_remote": True, "remote_scope": "GLOBAL"}]
                    if work_mode == "remote"
                    else [{"location_key": "city:cairo|EG", "country_code": "EG", "is_remote": False}]
                ),
                work_mode=work_mode,
                employment_type="full_time",
                description_text=description_text,
                posting_url=f"https://example.com/jobs/{job_id}/{idx}",
                apply_url=f"https://example.com/jobs/{job_id}/{idx}",
                url_normalized=f"https://example.com/jobs/{job_id}/{idx}",
                content_hash="a" * 64,
                first_seen_at=now,
                last_seen_at=now,
            )
            self.postings[p.id] = p
            p_list.append(p)

        job = Job(
            id=job_id,
            primary_posting_id=p_list[0].id,
            title=title,
            title_normalized=title.lower(),
            work_mode=work_mode,
            employment_type="full_time",
            countries=countries or [],
            location_keys=["remote:GLOBAL"] if work_mode == "remote" else ["city:cairo|EG"],
            status=status,
            posting_count=len(p_list),
            filter_decision=decision,
            first_seen_at=now,
            last_seen_at=now,
        )
        self.jobs[job.id] = job
        return job, p_list

    async def get_job_by_id(self, job_id: UUID) -> Job | None:
        return self.jobs.get(job_id)

    async def update_job_filter_decision(
        self, job_id: UUID, decision: FilterDecision
    ) -> None:
        if job_id in self.jobs:
            self.jobs[job_id].filter_decision = decision

    async def list_jobs(
        self, filters: JobListFilters, params: PageParams
    ) -> Page[JobListRow]:
        items: list[JobListRow] = []
        for job in self.jobs.values():
            if filters.decision and job.filter_decision != filters.decision:
                continue
            if filters.status and job.status != filters.status:
                continue
            should_exclude_applied = (
                filters.exclude_applied
                if filters.exclude_applied is not None
                else filters.decision
                in {
                    FilterDecision.APPROVED_BY_FITPATHY,
                    FilterDecision.RELEVANT,
                    FilterDecision.NEEDS_REVIEW,
                }
            )
            if should_exclude_applied and job.id in self.applied_job_ids:
                continue
            ai_ev = self.filter_repo.ai_evaluations.get(job.id)
            if (
                filters.rejected_by
                and filters.rejected_by.strip().lower() == "fitpathy"
                and (ai_ev is None or ai_ev.decision != FilterDecision.REJECTED)
            ):
                continue
            primary = self.postings.get(job.primary_posting_id) if job.primary_posting_id else None
            override = self.filter_repo.overrides.get(job.id)
            ev = self.filter_repo.evaluations.get(job.id)
            items.append(
                JobListRow(
                    job=job,
                    company_name="Acme Corp",
                    company_logo_url=None,
                    apply_url=primary.apply_url if primary else None,
                    posting_url=primary.posting_url if primary else None,
                    locations_raw=primary.locations_raw if primary else [],
                    salary_min=None,
                    salary_max=None,
                    salary_currency=None,
                    salary_interval=None,
                    rule_results=[r.to_dict() for r in ev.rule_results] if ev else [],
                    extracted_facts=ev.extracted_facts if ev else {},
                    has_override=override is not None,
                    override_decision=override.decision if override else None,
                    override_note=override.note if override else None,
                    ai_evaluation=ai_ev,
                )
            )
        if filters.sort == "match":
            items.sort(
                key=lambda r: r.ai_evaluation.match_percentage if r.ai_evaluation else -1,
                reverse=True,
            )
        return Page.create(items=items, total=len(items), params=params)

    async def get_job_detail(self, job_id: UUID) -> JobDetailRow | None:
        job = self.jobs.get(job_id)
        if job is None:
            return None
        linked = [
            LinkedPostingRow(
                posting=p,
                source_display_name="Acme Greenhouse",
                source_provider_kind="greenhouse",
            )
            for p in self.postings.values()
            if p.canonical_job_id == job_id
        ]
        primary = self.postings.get(job.primary_posting_id) if job.primary_posting_id else None
        ev = self.filter_repo.evaluations.get(job_id)
        ov = self.filter_repo.overrides.get(job_id)
        ai_ev = self.filter_repo.ai_evaluations.get(job_id)
        return JobDetailRow(
            job=job,
            company_name="Acme Corp",
            company_logo_url=None,
            company_website_domain="acme.com",
            primary_posting=primary,
            postings=linked,
            evaluation_decision=ev.decision if ev else None,
            rule_results=[r.to_dict() for r in ev.rule_results] if ev else [],
            extracted_facts=ev.extracted_facts if ev else {},
            evaluated_at=ev.evaluated_at if ev else None,
            profile_version=ev.profile_version if ev else None,
            rules_version=ev.rules_version if ev else None,
            override_decision=ov.decision if ov else None,
            override_note=ov.note if ov else None,
            ai_evaluation=ai_ev,
        )

    async def get_stats(self, now: datetime) -> JobStatsData:
        _ = now
        by_dec = {d.value: 0 for d in FilterDecision}
        for job in self.jobs.values():
            if job.id in self.applied_job_ids and job.filter_decision in {
                FilterDecision.RELEVANT,
                FilterDecision.NEEDS_REVIEW,
            }:
                continue
            by_dec[job.filter_decision.value] += 1
        return JobStatsData(
            total_open=len(self.jobs),
            total_closed=0,
            by_decision=by_dec,
            top_rejection_rules=[],
            new_today=len(self.jobs),
            new_last_7_days=len(self.jobs),
        )

    async def list_open_job_ids(self, *, limit: int = 200, offset: int = 0) -> list[UUID]:
        return [j.id for j in self.jobs.values() if j.status == JobStatus.OPEN][offset : offset + limit]

    async def list_ai_pending_open_job_ids(
        self,
        *,
        user_id: UUID,
        profile_version: int,
        prompt_version: int,
        limit: int = 50,
    ) -> list[UUID]:
        _ = user_id
        pending: list[tuple[int, UUID]] = []
        for j in self.jobs.values():
            if j.status != JobStatus.OPEN:
                continue
            ev = self.filter_repo.evaluations.get(j.id)
            if ev is None or ev.decision not in {
                FilterDecision.NEEDS_REVIEW,
                FilterDecision.RELEVANT,
            }:
                continue
            if j.id in self.filter_repo.overrides:
                continue
            primary = self.postings.get(j.primary_posting_id) if j.primary_posting_id else None
            ai_ev = self.filter_repo.ai_evaluations.get(j.id)
            if (
                ai_ev is not None
                and ai_ev.profile_version == profile_version
                and ai_ev.prompt_version == prompt_version
                and primary is not None
                and ai_ev.content_hash == primary.content_hash
            ):
                continue
            prio = 0 if ev.decision == FilterDecision.NEEDS_REVIEW else 1
            pending.append((prio, j.id))
        pending.sort(key=lambda pair: pair[0])
        return [jid for _, jid in pending[:limit]]

    async def count_ai_pending_open_jobs(
        self,
        *,
        user_id: UUID,
        profile_version: int,
        prompt_version: int,
    ) -> int:
        ids = await self.list_ai_pending_open_job_ids(
            user_id=user_id,
            profile_version=profile_version,
            prompt_version=prompt_version,
            limit=10000,
        )
        return len(ids)

    async def get_evaluation_inputs(self, job_ids: list[UUID]) -> list[JobEvaluationInput]:
        out: list[JobEvaluationInput] = []
        for jid in job_ids:
            job = self.jobs.get(jid)
            if job and job.primary_posting_id and job.primary_posting_id in self.postings:
                out.append(
                    JobEvaluationInput(
                        job=job,
                        primary_posting=self.postings[job.primary_posting_id],
                        company_name="Acme Corp",
                        linked_location_keys=job.location_keys,
                    )
                )
        return out

    async def unmerge_posting(
        self, job_id: UUID, posting_id: UUID, now: datetime
    ) -> Job | None:
        posting = self.postings.get(posting_id)
        if posting is None or posting.canonical_job_id != job_id:
            return None
        new_job = Job(
            primary_posting_id=posting.id,
            title=posting.title,
            title_normalized=posting.title_normalized,
            posting_count=1,
            first_seen_at=now,
            last_seen_at=now,
        )
        posting.canonical_job_id = new_job.id
        self.jobs[new_job.id] = new_job
        self.jobs[job_id].posting_count -= 1
        return new_job

    async def delete_rejected_jobs(
        self, *, status: JobStatus | None = None, now: datetime | None = None
    ) -> tuple[int, int]:
        _ = now
        target_ids = [
            j.id
            for j in self.jobs.values()
            if j.filter_decision == FilterDecision.REJECTED
            and j.id not in self.applied_job_ids
            and (status is None or j.status == status)
        ]
        target_set = set(target_ids)
        posting_ids = [
            p.id
            for p in self.postings.values()
            if p.canonical_job_id in target_set
        ]
        for pid in posting_ids:
            self.postings.pop(pid, None)
        for jid in target_ids:
            self.jobs.pop(jid, None)
            self.filter_repo.evaluations.pop(jid, None)
            self.filter_repo.overrides.pop(jid, None)
        return len(target_ids), len(posting_ids)


@pytest.fixture
async def m3_client(
    test_settings: Settings,
    fake_clock: FakeClock,
    sample_user: User,
    jwt_service: JwtService,
) -> AsyncIterator[
    tuple[httpx.AsyncClient, dict[str, str], FakeJobRepository, FakeFilterRepository, FakeFilteringQueue]
]:
    filter_repo = FakeFilterRepository()
    job_repo = FakeJobRepository(filter_repo)
    f_queue = FakeFilteringQueue()
    uow = FakeUnitOfWork()

    app = create_app(settings=test_settings, clock=fake_clock)
    app.dependency_overrides[get_job_repository] = lambda: job_repo
    app.dependency_overrides[get_filter_repository] = lambda: filter_repo
    app.dependency_overrides[get_filtering_queue] = lambda: f_queue
    app.dependency_overrides[get_uow] = lambda: uow

    access = jwt_service.create_access_token(
        sample_user.id, sample_user.username, sample_user.email
    )
    headers = {"Authorization": f"Bearer {access.token}"}

    async with httpx.AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        yield client, headers, job_repo, filter_repo, f_queue

    app.dependency_overrides.clear()


async def test_filter_profile_options_preview_and_update(
    m3_client: tuple[
        httpx.AsyncClient, dict[str, str], FakeJobRepository, FakeFilterRepository, FakeFilteringQueue
    ],
) -> None:
    client, headers, job_repo, _, f_queue = m3_client
    job_repo.seed_job(title="Backend Engineer", work_mode="remote")
    job_repo.seed_job(
        title="Staff Accountant",
        work_mode="onsite",
        countries=["EG"],
        description_text="Manage financial reporting.",
        decision=FilterDecision.REJECTED,
    )

    # Options endpoint
    opts_res = await client.get("/api/v1/filters/options", headers=headers)
    assert opts_res.status_code == 200
    opts = opts_res.json()
    assert any(r["id"] == "backend" for r in opts["role_families"])
    assert any(s["id"] == "python" for s in opts["skills"])
    assert any(c["code"] == "EG" for c in opts["countries"])

    # Get default profile
    prof_res = await client.get("/api/v1/filters/profile", headers=headers)
    assert prof_res.status_code == 200
    prof = prof_res.json()
    assert prof["home_country_code"] == "EG"
    assert prof["version"] == 1
    assert prof["respect_remote_scope"] is True

    # Dry-run preview
    preview_payload = {
        "home_country_code": "EG",
        "target_role_families": ["backend", "software_engineering"],
        "include_title_keywords": [],
        "exclude_title_keywords": [],
        "excluded_seniority": ["senior", "staff"],
        "years_of_experience": 1,
        "experience_tolerance_years": 1,
        "known_skills": ["python", "fastapi"],
        "known_languages": ["english", "arabic"],
        "accepted_work_modes": ["remote", "hybrid", "onsite"],
        "relocation_regions": ["EU", "UK"],
        "excluded_employment_types": ["internship"],
        "unknown_visa_policy": "needs_review",
        "respect_remote_scope": True,
    }
    prev_res = await client.post("/api/v1/filters/preview", json=preview_payload, headers=headers)
    assert prev_res.status_code == 200
    prev = prev_res.json()
    assert prev["evaluated_count"] == 2
    assert prev["counts"]["relevant"] == 1
    assert prev["counts"]["rejected"] == 1

    # Save profile -> version increments and re-evaluation enqueued
    upd_res = await client.put("/api/v1/filters/profile", json=preview_payload, headers=headers)
    assert upd_res.status_code == 200
    assert upd_res.json()["version"] == 2
    assert len(f_queue.reevaluated) == 1

    # Invalid country rejected with 422
    bad_payload = {**preview_payload, "home_country_code": "ZZ"}
    bad_res = await client.put("/api/v1/filters/profile", json=bad_payload, headers=headers)
    assert bad_res.status_code == 422


async def test_jobs_list_detail_override_and_unmerge(
    m3_client: tuple[
        httpx.AsyncClient, dict[str, str], FakeJobRepository, FakeFilterRepository, FakeFilteringQueue
    ],
) -> None:
    client, headers, job_repo, _, f_queue = m3_client
    job, postings = job_repo.seed_job(
        title="Backend Engineer",
        work_mode="remote",
        decision=FilterDecision.RELEVANT,
        extra_postings=1,
    )

    # Stats
    stats_res = await client.get("/api/v1/jobs/stats", headers=headers)
    assert stats_res.status_code == 200
    assert stats_res.json()["total_open"] == 1

    # List & detail
    list_res = await client.get("/api/v1/jobs?decision=relevant", headers=headers)
    assert list_res.status_code == 200
    assert list_res.json()["total"] == 1

    detail_res = await client.get(f"/api/v1/jobs/{job.id}", headers=headers)
    assert detail_res.status_code == 200
    assert len(detail_res.json()["postings"]) == 2

    # Manual override to rejected
    ov_res = await client.put(
        f"/api/v1/jobs/{job.id}/override",
        json={"decision": "rejected", "note": "Not interested in this domain"},
        headers=headers,
    )
    assert ov_res.status_code == 200
    assert job_repo.jobs[job.id].filter_decision == FilterDecision.REJECTED

    # Delete override restores to pending (no evaluation seeded)
    del_res = await client.delete(f"/api/v1/jobs/{job.id}/override", headers=headers)
    assert del_res.status_code == 204
    assert job_repo.jobs[job.id].filter_decision == FilterDecision.PENDING

    # Unmerge second posting
    unmerge_res = await client.post(
        f"/api/v1/jobs/{job.id}/postings/{postings[1].id}/unmerge",
        headers=headers,
    )
    assert unmerge_res.status_code == 201
    assert unmerge_res.json()["original_job_id"] == str(job.id)
    assert len(f_queue.evaluated) == 1


async def test_bulk_reject_and_applied_jobs_excluded_from_relevant_and_needs_review(
    m3_client: tuple[
        httpx.AsyncClient, dict[str, str], FakeJobRepository, FakeFilterRepository, FakeFilteringQueue
    ],
) -> None:
    client, headers, job_repo, _, _ = m3_client
    j_rel, _ = job_repo.seed_job(title="Backend Engineer", decision=FilterDecision.RELEVANT)
    j_rev, _ = job_repo.seed_job(title="Platform Engineer", decision=FilterDecision.NEEDS_REVIEW)
    j_applied, _ = job_repo.seed_job(title="Applied Role", decision=FilterDecision.RELEVANT)
    job_repo.applied_job_ids.add(j_applied.id)

    # Applied job is hidden from Relevant list & Relevant stats count, but still visible in All
    rel_list = await client.get("/api/v1/jobs?decision=relevant", headers=headers)
    assert rel_list.status_code == 200
    assert [item["id"] for item in rel_list.json()["items"]] == [str(j_rel.id)]

    all_list = await client.get("/api/v1/jobs", headers=headers)
    assert all_list.status_code == 200
    assert all_list.json()["total"] == 3

    stats = await client.get("/api/v1/jobs/stats", headers=headers)
    assert stats.status_code == 200
    assert stats.json()["by_decision"]["relevant"] == 1
    assert stats.json()["by_decision"]["needs_review"] == 1

    # Bulk reject Relevant + Needs Review jobs in one request
    bulk_res = await client.put(
        "/api/v1/jobs/override/bulk",
        json={"job_ids": [str(j_rel.id), str(j_rev.id), str(uuid4())], "decision": "rejected"},
        headers=headers,
    )
    assert bulk_res.status_code == 200
    assert bulk_res.json() == {"updated_count": 2, "decision": "rejected"}
    assert job_repo.jobs[j_rel.id].filter_decision == FilterDecision.REJECTED
    assert job_repo.jobs[j_rev.id].filter_decision == FilterDecision.REJECTED


async def test_delete_rejected_jobs_endpoint_reclaims_postings_and_preserves_applied(
    m3_client: tuple[
        httpx.AsyncClient, dict[str, str], FakeJobRepository, FakeFilterRepository, FakeFilteringQueue
    ],
) -> None:
    client, headers, job_repo, _, _ = m3_client
    j_rel, _ = job_repo.seed_job(title="Backend Engineer", decision=FilterDecision.RELEVANT)
    j_rej_open, _ = job_repo.seed_job(
        title="Staff Accountant",
        decision=FilterDecision.REJECTED,
        status=JobStatus.OPEN,
        extra_postings=1,
    )
    j_rej_closed, _ = job_repo.seed_job(
        title="Closed Sales Rep",
        decision=FilterDecision.REJECTED,
        status=JobStatus.CLOSED,
    )
    j_rej_applied, _ = job_repo.seed_job(
        title="Applied Then Rejected",
        decision=FilterDecision.REJECTED,
        status=JobStatus.OPEN,
    )
    job_repo.applied_job_ids.add(j_rej_applied.id)

    # Unauthenticated request is rejected
    unauth = await client.delete("/api/v1/jobs/rejected")
    assert unauth.status_code == 401

    # Delete only closed rejected jobs
    closed_res = await client.delete("/api/v1/jobs/rejected?status=closed", headers=headers)
    assert closed_res.status_code == 200
    assert closed_res.json() == {"deleted_jobs": 1, "deleted_postings": 1}
    assert j_rej_closed.id not in job_repo.jobs
    assert j_rej_open.id in job_repo.jobs

    # Delete all remaining rejected jobs (preserves relevant + tracked application)
    all_res = await client.delete("/api/v1/jobs/rejected", headers=headers)
    assert all_res.status_code == 200
    assert all_res.json() == {"deleted_jobs": 1, "deleted_postings": 2}
    assert j_rej_open.id not in job_repo.jobs
    assert j_rel.id in job_repo.jobs
    assert j_rej_applied.id in job_repo.jobs
    assert all(p.canonical_job_id != j_rej_open.id for p in job_repo.postings.values())


async def test_fitpathy_ai_status_trigger_and_job_listing_endpoints(
    test_settings: Settings,
    fake_clock: FakeClock,
    sample_user: User,
    jwt_service: JwtService,
) -> None:
    filter_repo = FakeFilterRepository()
    job_repo = FakeJobRepository(filter_repo)
    queue = FakeFilteringQueue()
    uow = FakeUnitOfWork()
    enc = SecretEncryptionService(test_settings.encryption_key)

    app = create_app(settings=test_settings, clock=fake_clock)
    app.dependency_overrides[get_job_repository] = lambda: job_repo
    app.dependency_overrides[get_filter_repository] = lambda: filter_repo
    app.dependency_overrides[get_filtering_queue] = lambda: queue
    app.dependency_overrides[get_uow] = lambda: uow

    access = jwt_service.create_access_token(
        sample_user.id, sample_user.username, sample_user.email
    )
    headers = {"Authorization": f"Bearer {access.token}"}

    # Seed an enabled AI model for the user with encrypted API key
    ai_model = await filter_repo.create_ai_model(
        AIModelDataClass(
            user_id=sample_user.id,
            agent_name="Fitpathy",
            provider=AIProvider.GEMINI,
            model_id="gemini-2.5-flash-lite",
            priority=1,
            enabled=True,
            encrypted_api_key=enc.encrypt("AIzaFakeGeminiKey12345"),
            jobs_batch_size=10,
            max_requests_per_day=400,
        )
    )

    # Seed jobs with Fitpathy evaluations + 1 pending needs_review job
    j_approved_hi, _ = job_repo.seed_job(
        title="Backend Python Engineer",
        decision=FilterDecision.APPROVED_BY_FITPATHY,
    )
    j_approved_lo, _ = job_repo.seed_job(
        title="Platform Engineer",
        decision=FilterDecision.APPROVED_BY_FITPATHY,
    )
    j_ai_rej, _ = job_repo.seed_job(
        title="Hidden Lead Role",
        decision=FilterDecision.REJECTED,
    )
    j_pending, _ = job_repo.seed_job(
        title="Ambiguous Visa Role",
        decision=FilterDecision.NEEDS_REVIEW,
    )

    profile = await filter_repo.get_or_create_profile(sample_user.id)
    now = fake_clock.now()
    for j, dec in [
        (j_approved_hi, FilterDecision.RELEVANT),
        (j_approved_lo, FilterDecision.NEEDS_REVIEW),
        (j_ai_rej, FilterDecision.RELEVANT),
        (j_pending, FilterDecision.NEEDS_REVIEW),
    ]:
        await filter_repo.upsert_evaluation(
            JobFilterEvaluation(
                job_id=j.id,
                user_id=sample_user.id,
                decision=dec,
                rule_results=[],
                extracted_facts={},
                profile_version=profile.version,
                rules_version=2,
                evaluated_at=now,
            )
        )

    await filter_repo.upsert_ai_evaluations(
        [
            JobAIEvaluation(
                job_id=j_approved_hi.id,
                user_id=sample_user.id,
                agent_name="Fitpathy",
                model_id=ai_model.id,
                model_name=ai_model.model_id,
                prompt_version=AI_PROMPT_VERSION,
                stage1_decision=FilterDecision.RELEVANT,
                decision=FilterDecision.APPROVED_BY_FITPATHY,
                match_percentage=92,
                reason="Excellent Python/FastAPI fit.",
                strengths=["Python", "FastAPI"],
                concerns=[],
                profile_version=profile.version,
                content_hash="a" * 64,
                evaluated_at=now,
            ),
            JobAIEvaluation(
                job_id=j_approved_lo.id,
                user_id=sample_user.id,
                agent_name="Fitpathy",
                model_id=ai_model.id,
                model_name=ai_model.model_id,
                prompt_version=AI_PROMPT_VERSION,
                stage1_decision=FilterDecision.NEEDS_REVIEW,
                decision=FilterDecision.APPROVED_BY_FITPATHY,
                match_percentage=74,
                reason="Good platform fit; visa likely supported.",
                strengths=["Docker"],
                concerns=["Visa implicit"],
                profile_version=profile.version,
                content_hash="a" * 64,
                evaluated_at=now,
            ),
            JobAIEvaluation(
                job_id=j_ai_rej.id,
                user_id=sample_user.id,
                agent_name="Fitpathy",
                model_id=ai_model.id,
                model_name=ai_model.model_id,
                prompt_version=AI_PROMPT_VERSION,
                stage1_decision=FilterDecision.RELEVANT,
                decision=FilterDecision.REJECTED,
                match_percentage=28,
                reason="Body requires 7+ years leading architecture.",
                strengths=[],
                concerns=["7+ YoE"],
                profile_version=profile.version,
                content_hash="a" * 64,
                evaluated_at=now,
            ),
        ]
    )

    try:
        async with httpx.AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            # 1. AI status reports enabled + 1 pending eligible job
            st = await client.get("/api/v1/filters/ai-status", headers=headers)
            assert st.status_code == 200
            st_data = st.json()
            assert st_data["enabled"] is True
            assert st_data["agent_name"] == "Fitpathy"
            assert st_data["model_id"] == "gemini-2.5-flash-lite"
            assert st_data["enabled_models_count"] == 1
            assert st_data["available_models_count"] == 1
            assert st_data["pending_jobs"] == 1
            assert st_data["daily_batch_limit"] == 400

            # 2. Trigger on-demand Fitpathy run
            trig = await client.post("/api/v1/filters/ai-evaluate", headers=headers)
            assert trig.status_code == 202
            assert trig.json()["enqueued"] is True
            assert queue.ai_evaluated == [sample_user.id]

            # 3. List Fitpathy-approved jobs sorted by match percentage
            approved_res = await client.get(
                "/api/v1/jobs?decision=approved_by_fitpathy&sort=match",
                headers=headers,
            )
            assert approved_res.status_code == 200
            items = approved_res.json()["items"]
            assert [i["id"] for i in items] == [str(j_approved_hi.id), str(j_approved_lo.id)]
            assert items[0]["ai_evaluation"]["match_percentage"] == 92
            assert items[0]["ai_evaluation"]["model_id"] == "gemini-2.5-flash-lite"

            # 4. Filter rejected tab by Fitpathy rejections
            rej_res = await client.get(
                "/api/v1/jobs?decision=rejected&rejected_by=fitpathy",
                headers=headers,
            )
            assert rej_res.status_code == 200
            assert len(rej_res.json()["items"]) == 1
            assert rej_res.json()["items"][0]["id"] == str(j_ai_rej.id)
            assert rej_res.json()["items"][0]["ai_evaluation"]["match_percentage"] == 28

            # 5. Clearing a manual override restores approved_by_fitpathy
            await client.put(
                f"/api/v1/jobs/{j_approved_hi.id}/override",
                json={"decision": "rejected"},
                headers=headers,
            )
            assert job_repo.jobs[j_approved_hi.id].filter_decision == FilterDecision.REJECTED
            del_ov = await client.delete(
                f"/api/v1/jobs/{j_approved_hi.id}/override",
                headers=headers,
            )
            assert del_ov.status_code == 204
            assert (
                job_repo.jobs[j_approved_hi.id].filter_decision
                == FilterDecision.APPROVED_BY_FITPATHY
            )
    finally:
        app.dependency_overrides.clear()


async def test_ai_models_crud_encryption_and_capacity_gate(
    m3_client: tuple[
        httpx.AsyncClient, dict[str, str], FakeJobRepository, FakeFilterRepository, FakeFilteringQueue
    ],
    test_settings: Settings,
    sample_user: User,
    fake_clock: FakeClock,
) -> None:
    client, headers, job_repo, filter_repo, queue = m3_client
    enc = SecretEncryptionService(test_settings.encryption_key)

    # Seed one pending job so trigger checks focus on model availability & capacity
    profile = await filter_repo.get_or_create_profile(sample_user.id)
    j_pending, _ = job_repo.seed_job(title="Backend Engineer", decision=FilterDecision.NEEDS_REVIEW)
    await filter_repo.upsert_evaluation(
        JobFilterEvaluation(
            job_id=j_pending.id,
            user_id=sample_user.id,
            decision=FilterDecision.NEEDS_REVIEW,
            rule_results=[],
            extracted_facts={},
            profile_version=profile.version,
            rules_version=2,
            evaluated_at=fake_clock.now(),
        )
    )

    # 1. With no AI models configured, status is disabled and trigger refuses to enqueue
    st0 = await client.get("/api/v1/filters/ai-status", headers=headers)
    assert st0.status_code == 200
    assert st0.json()["enabled"] is False
    assert st0.json()["enabled_models_count"] == 0
    assert st0.json()["available_models_count"] == 0

    trig0 = await client.post("/api/v1/filters/ai-evaluate", headers=headers)
    assert trig0.status_code == 202
    assert trig0.json()["enqueued"] is False
    assert queue.ai_evaluated == []

    # 2. Create primary AI model -> API key encrypted in DB, masked in response
    raw_key_1 = "AIzaSySecretKeyNumberOne9999"
    create1 = await client.post(
        "/api/v1/filters/ai-models",
        json={
            "provider": "gemini",
            "model_id": "gemini-2.5-flash-lite",
            "priority": 1,
            "enabled": True,
            "api_key": raw_key_1,
            "max_requests_per_day": 1,
        },
        headers=headers,
    )
    assert create1.status_code == 201
    m1 = create1.json()
    assert m1["api_key_preview"] == "AIza••••9999"
    assert "encrypted_api_key" not in m1
    assert "api_key" not in m1
    assert raw_key_1 not in create1.text

    stored_m1 = filter_repo.ai_models[UUID(m1["id"])]
    assert stored_m1.encrypted_api_key != raw_key_1
    assert enc.decrypt(stored_m1.encrypted_api_key) == raw_key_1

    # 3. Duplicate priority for same user + agent returns 409 Conflict
    dup = await client.post(
        "/api/v1/filters/ai-models",
        json={
            "provider": "gemini",
            "model_id": "gemini-2.5-flash",
            "priority": 1,
            "api_key": "AIzaSyAnotherKey5555",
        },
        headers=headers,
    )
    assert dup.status_code == 409

    # 4. Create secondary model (initially disabled)
    create2 = await client.post(
        "/api/v1/filters/ai-models",
        json={
            "provider": "gemini",
            "model_id": "gemini-2.5-flash",
            "priority": 2,
            "enabled": False,
            "api_key": "AIzaSySecondKey8888",
            "max_requests_per_day": 5,
        },
        headers=headers,
    )
    assert create2.status_code == 201
    m2 = create2.json()

    # 5. PATCH model 1 without api_key preserves encrypted key
    patch1 = await client.patch(
        f"/api/v1/filters/ai-models/{m1['id']}",
        json={"jobs_batch_size": 12},
        headers=headers,
    )
    assert patch1.status_code == 200
    assert patch1.json()["jobs_batch_size"] == 12
    assert enc.decrypt(filter_repo.ai_models[UUID(m1["id"])].encrypted_api_key) == raw_key_1

    # 6. Exhaust model 1 daily quota while model 2 is disabled -> trigger refuses to enqueue
    await filter_repo.record_ai_batch(
        AIEvaluationBatchLog(
            user_id=sample_user.id,
            model_id=UUID(m1["id"]),
            jobs_count=5,
            status="succeeded",
            created_at=fake_clock.now(),
        )
    )
    st_cap = await client.get("/api/v1/filters/ai-status", headers=headers)
    assert st_cap.status_code == 200
    assert st_cap.json()["enabled"] is True
    assert st_cap.json()["available_models_count"] == 0

    trig_cap = await client.post("/api/v1/filters/ai-evaluate", headers=headers)
    assert trig_cap.status_code == 202
    assert trig_cap.json()["enqueued"] is False
    assert queue.ai_evaluated == []

    # 7. Enable model 2 -> capacity restored -> trigger enqueues!
    patch2 = await client.patch(
        f"/api/v1/filters/ai-models/{m2['id']}",
        json={"enabled": True},
        headers=headers,
    )
    assert patch2.status_code == 200
    assert patch2.json()["has_capacity"] is True

    list_res = await client.get("/api/v1/filters/ai-models", headers=headers)
    assert list_res.status_code == 200
    assert [item["priority"] for item in list_res.json()["items"]] == [1, 2]

    trig_ok = await client.post("/api/v1/filters/ai-evaluate", headers=headers)
    assert trig_ok.status_code == 202
    assert trig_ok.json()["enqueued"] is True
    assert queue.ai_evaluated == [sample_user.id]

    # 8. Delete model 2 -> 204 and subsequent GET -> 404
    del2 = await client.delete(f"/api/v1/filters/ai-models/{m2['id']}", headers=headers)
    assert del2.status_code == 204
    get_deleted = await client.get(f"/api/v1/filters/ai-models/{m2['id']}", headers=headers)
    assert get_deleted.status_code == 404

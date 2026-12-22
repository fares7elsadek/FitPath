from datetime import UTC, datetime

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.modules.auth.domain.entities.user_entity import User
from app.modules.auth.infrastructure.repositories.sqlalchemy_user_repository import (
    SqlAlchemyUserRepository,
)
from app.modules.companies.domain.entities.company_entity import Company
from app.modules.companies.infrastructure.repositories.sqlalchemy_company_repository import (
    SqlAlchemyCompanyRepository,
)
from app.modules.filtering.application.use_cases.filter_use_cases import FilterService
from app.modules.filtering.infrastructure.repositories.sqlalchemy_filter_repository import (
    SqlAlchemyFilterRepository,
)
from app.modules.jobs.application.ingestion_sink import JobIngestionSink
from app.modules.jobs.application.use_cases.job_use_cases import JobService
from app.modules.jobs.domain.entities.job_entity import FilterDecision, JobStatus
from app.modules.jobs.domain.repository.job_repository import JobListFilters
from app.modules.jobs.infrastructure.repositories.sqlalchemy_job_repository import (
    SqlAlchemyJobRepository,
)
from app.modules.sources.domain.entities.posting_dto import (
    EmploymentType,
    NormalizedPosting,
    RawLocation,
    RawPosting,
    WorkMode,
)
from app.modules.sources.domain.entities.source_entity import JobSource, ProviderKind
from app.modules.sources.infrastructure.repositories.sqlalchemy_source_repository import (
    SqlAlchemyJobSourceRepository,
)
from app.shared.domain.pagination import PageParams
from app.shared.infrastructure.uow import SqlAlchemyUnitOfWork
from tests.conftest import FakeClock

pytestmark = pytest.mark.integration


def _pair(
    *,
    ext_id: str,
    title: str,
    location: str,
    description: str,
    url: str,
    work_mode: WorkMode | None = WorkMode.HYBRID,
    req_id: str | None = None,
) -> tuple[RawPosting, NormalizedPosting]:
    raw = RawPosting(external_id=ext_id, url=url, title=title, payload={"id": ext_id})
    norm = NormalizedPosting(
        external_id=ext_id,
        title=title,
        locations=[RawLocation(raw=location, is_remote="remote" in location.lower())],
        employment_type=EmploymentType.FULL_TIME,
        work_mode=work_mode,
        description_text=description,
        posting_url=url,
        apply_url=url,
        requisition_id=req_id,
        department="Engineering",
    )
    return raw, norm


async def test_ingestion_lifecycle_dedupe_unmerge_and_filtering_e2e(
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    clock = FakeClock(datetime(2026, 12, 22, 10, 0, tzinfo=UTC))
    uow = SqlAlchemyUnitOfWork(db_session)

    user_repo = SqlAlchemyUserRepository(db_session)
    user = await user_repo.create(
        User(
            firstname="Fares",
            lastname="Dev",
            email="m3-test@example.com",
            username="m3tester",
            password_hash="hashed-password-placeholder",
        )
    )

    company_repo = SqlAlchemyCompanyRepository(db_session)
    company = await company_repo.create(
        Company(name="NavVis GmbH", normalized_name="navvis", website_domain="navvis.com")
    )

    source_repo = SqlAlchemyJobSourceRepository(db_session)
    src_gh = await source_repo.create(
        JobSource(
            company_id=company.id,
            provider_kind=ProviderKind.GREENHOUSE,
            provider_key="navvis",
            display_name="NavVis Greenhouse",
            config={"board_token": "navvis"},
        )
    )
    src_lever = await source_repo.create(
        JobSource(
            company_id=company.id,
            provider_kind=ProviderKind.LEVER,
            provider_key="eu:navvis",
            display_name="NavVis Lever",
            config={"site": "navvis", "region": "eu"},
        )
    )
    await db_session.flush()

    job_repo = SqlAlchemyJobRepository(db_session)
    filter_repo = SqlAlchemyFilterRepository(db_session)
    sink = JobIngestionSink(job_repo=job_repo, settings=test_settings, clock=clock)

    p1 = _pair(
        ext_id="gh-100",
        title="Backend Engineer (m/w/d)",
        location="Berlin, Germany",
        description="Requirements\n1+ years Python and FastAPI.\nBenefits\nVisa sponsorship and relocation package.",
        url="https://job-boards.eu.greenhouse.io/navvis/jobs/100",
    )
    p2 = _pair(
        ext_id="gh-200",
        title="Senior Accountant",
        location="Berlin, Germany",
        description="Requirements\n3+ years accounting.",
        url="https://job-boards.eu.greenhouse.io/navvis/jobs/200",
    )

    # 1. Initial scan -> 2 new postings, 2 canonical jobs
    sum1 = await sink.ingest(src_gh, [p1, p2], is_complete=True)
    assert (sum1.seen, sum1.new, sum1.updated, sum1.closed) == (2, 2, 0, 0)
    assert len(sink.last_changed_job_ids) == 2

    # 2. Repeat identical scan -> 0 new, 0 updated (idempotent!)
    clock.advance(minutes=30)
    sum2 = await sink.ingest(src_gh, [p1, p2], is_complete=True)
    assert (sum2.seen, sum2.new, sum2.updated, sum2.closed) == (2, 0, 0, 0)
    assert sink.last_changed_job_ids == []

    # 3. Cross-source duplicate from Lever (same company, same normalized title + Berlin) -> merges!
    p1_lever = _pair(
        ext_id="lv-999",
        title="Backend Engineer",
        location="Berlin, DE",
        description="Requirements\n1+ years Python and FastAPI.\nBenefits\nVisa sponsorship and relocation package.",
        url="https://jobs.eu.lever.co/navvis/lv-999",
    )
    sum3 = await sink.ingest(src_lever, [p1_lever], is_complete=True)
    assert sum3.new == 1
    page_all = await job_repo.list_jobs(
        JobListFilters(status=JobStatus.OPEN), PageParams(page=1, size=20)
    )
    assert page_all.total == 2  # merged into existing canonical job!
    backend_row = next(r for r in page_all.items if "Backend" in r.job.title)
    assert backend_row.job.posting_count == 2

    # 4. Run filtering service -> Backend=relevant, Accountant=rejected
    filter_service = FilterService(
        filter_repo=filter_repo,
        job_repo=job_repo,
        uow=uow,
        clock=clock,
    )
    profile = await filter_service.get_profile(user.id)
    evaluated = await filter_service.reevaluate_all_for_user(user.id)
    assert evaluated == 2

    stats = await job_repo.get_stats(clock.now())
    assert stats.by_decision["relevant"] == 1
    assert stats.by_decision["rejected"] == 1

    # 5. Manual override survives re-evaluation; deleting override restores rule decision
    job_service = JobService(
        job_repo=job_repo,
        filter_repo=filter_repo,
        uow=uow,
        clock=clock,
    )
    await job_service.set_override(
        user_id=user.id,
        job_id=backend_row.job.id,
        decision=FilterDecision.REJECTED,
        note="Already applied directly",
    )
    await filter_service.evaluate_jobs_for_profile(profile, [backend_row.job.id])
    refetched = await job_repo.get_job_by_id(backend_row.job.id)
    assert refetched is not None and refetched.filter_decision == FilterDecision.REJECTED

    await job_service.delete_override(job_id=backend_row.job.id)
    restored = await job_repo.get_job_by_id(backend_row.job.id)
    assert restored is not None and restored.filter_decision == FilterDecision.RELEVANT

    # 6. Unmerge the Lever posting -> 3 canonical jobs
    detail = await job_service.get_job_detail(backend_row.job.id)
    lever_posting = next(lp.posting for lp in detail.postings if lp.posting.external_id == "lv-999")
    split_job = await job_service.unmerge_posting(
        job_id=backend_row.job.id,
        posting_id=lever_posting.id,
    )
    assert split_job.id != backend_row.job.id

    # 7. Missing posting closes only after 2 complete scans, then reopens when it returns
    clock.advance(hours=1)
    miss1 = await sink.ingest(src_gh, [p1], is_complete=True)  # p2 missing #1
    assert miss1.closed == 0

    clock.advance(hours=1)
    miss2 = await sink.ingest(src_gh, [p1], is_complete=True)  # p2 missing #2 -> CLOSED
    assert miss2.closed == 1

    clock.advance(hours=1)
    reopen = await sink.ingest(src_gh, [p1, p2], is_complete=True)  # p2 returns -> REOPENED
    assert reopen.updated == 1

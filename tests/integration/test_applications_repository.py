from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.modules.applications.application.use_cases.application_use_cases import (
    ApplicationService,
)
from app.modules.applications.domain.entities.application_entity import (
    ApplicationStatus,
    DocumentType,
    InterviewKind,
    InterviewOutcome,
)
from app.modules.applications.infrastructure.repositories.sqlalchemy_application_repository import (
    SqlAlchemyApplicationRepository,
)
from app.modules.auth.domain.entities.user_entity import User
from app.modules.auth.infrastructure.repositories.sqlalchemy_user_repository import (
    SqlAlchemyUserRepository,
)
from app.modules.companies.domain.entities.company_entity import Company
from app.modules.companies.infrastructure.repositories.sqlalchemy_company_repository import (
    SqlAlchemyCompanyRepository,
)
from app.modules.jobs.application.ingestion_sink import JobIngestionSink
from app.modules.jobs.domain.entities.job_entity import JobStatus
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


class _FakeRenderer:
    async def render_pdf(self, *, yaml_content: str, doc_type: DocumentType) -> bytes:
        _ = yaml_content, doc_type
        return b"%PDF-1.7\n%%EOF"


async def test_applications_repository_and_service_e2e_in_postgres(
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    clock = FakeClock(datetime(2026, 12, 23, 12, 0, tzinfo=UTC))
    uow = SqlAlchemyUnitOfWork(db_session)

    user = await SqlAlchemyUserRepository(db_session).create(
        User(
            firstname="Fares",
            lastname="Elsadek",
            email="m4-test@example.com",
            username="m4tester",
            password_hash="hashed-password-placeholder",
        )
    )
    company = await SqlAlchemyCompanyRepository(db_session).create(
        Company(name="adjoe GmbH", normalized_name="adjoe", website_domain="adjoe.io")
    )
    source = await SqlAlchemyJobSourceRepository(db_session).create(
        JobSource(
            company_id=company.id,
            provider_kind=ProviderKind.ASHBY,
            provider_key="adjoe-m4",
            display_name="adjoe",
            config={"board_name": "adjoe"},
        )
    )
    await db_session.flush()

    job_repo = SqlAlchemyJobRepository(db_session)
    sink = JobIngestionSink(job_repo=job_repo, settings=test_settings, clock=clock)
    raw = RawPosting(
        external_id="adj-1",
        url="https://jobs.ashbyhq.com/adjoe/adj-1",
        title="Backend Engineer",
        payload={"id": "adj-1"},
    )
    norm = NormalizedPosting(
        external_id="adj-1",
        title="Backend Engineer",
        locations=[RawLocation(raw="Hamburg, Germany")],
        employment_type=EmploymentType.FULL_TIME,
        work_mode=WorkMode.HYBRID,
        description_text="Build high-throughput Go and Python services.",
        posting_url=raw.url,
        apply_url=raw.url,
    )
    await sink.ingest(source, [(raw, norm)], is_complete=True)
    job_id = sink.last_changed_job_ids[0]

    app_repo = SqlAlchemyApplicationRepository(db_session)
    service = ApplicationService(
        app_repo=app_repo,
        job_repo=job_repo,
        renderer=_FakeRenderer(),
        uow=uow,
        clock=clock,
    )

    await service.update_settings(
        user.id,
        candidate_name="Fares Elsadek",
        prompt_template="Tailor for [company_name]:\n[job_description]",
        base_cv_yaml="cv:\n  name: Fares Elsadek\n",
        filename_pattern="{candidate_name}_{job_title}_{company_name}_{doc_type}",
    )

    # Start from job -> pre-populates CV YAML from base_cv_yaml
    app, created = await service.start_from_job(user_id=user.id, job_id=job_id)
    assert created is True
    assert app.status == ApplicationStatus.PREPARING

    # Job list now includes application_id & application_status
    jobs_page = await job_repo.list_jobs(
        JobListFilters(status=JobStatus.OPEN), PageParams(page=1, size=10)
    )
    assert jobs_page.items[0].application_id == app.id
    assert jobs_page.items[0].application_status == "preparing"

    # Prompt injection works
    rendered, _ = await service.get_rendered_prompt(application_id=app.id, user_id=user.id)
    assert "Tailor for adjoe GmbH:" in rendered
    assert "Build high-throughput Go and Python services." in rendered

    # Ephemeral PDF generation updates last_generated_at & logs event
    pdf_bytes, filename = await service.generate_document_pdf(
        application_id=app.id,
        user_id=user.id,
        doc_type=DocumentType.CV,
    )
    assert pdf_bytes.startswith(b"%PDF-")
    assert filename == "Fares_Elsadek_Backend_Engineer_adjoe_GmbH_CV.pdf"

    # Transition to applied + set overdue follow-up + add interview
    await service.update_application(
        application_id=app.id,
        user_id=user.id,
        fields_set={"status", "next_follow_up_at"},
        status=ApplicationStatus.APPLIED,
        next_follow_up_at=clock.now() - timedelta(days=1),
    )
    await service.add_interview(
        application_id=app.id,
        user_id=user.id,
        round_name="Technical Round 1",
        kind=InterviewKind.TECHNICAL,
        scheduled_at=clock.now() + timedelta(days=2),
        outcome=InterviewOutcome.PENDING,
    )

    board = await service.get_board(user.id)
    assert board.counts_by_status["applied"] == 1
    assert board.overdue_follow_ups == 1
    assert board.upcoming_interviews == 1

    detail = await service.get_detail(app.id, user.id)
    assert detail.cv_document is not None
    assert detail.cv_document.last_generated_at is not None
    assert len(detail.interviews) == 1
    assert len(detail.events) >= 4

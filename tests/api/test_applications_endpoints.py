from collections.abc import AsyncIterator
from datetime import datetime
from uuid import UUID

import httpx
from httpx import ASGITransport
import pytest

from app.config import Settings
from app.main import create_app
from app.modules.applications.domain.entities.application_entity import (
    Application,
    ApplicationDocument,
    ApplicationEvent,
    ApplicationInterview,
    ApplicationSettings,
    ApplicationStatus,
    DocumentType,
)
from app.modules.applications.domain.repository.application_repository import (
    ApplicationBoardData,
    ApplicationDetailData,
    ApplicationListFilters,
    ApplicationListRow,
)
from app.modules.applications.domain.services.job_url_extractor import (
    ExtractedJobUrlData,
)
from app.modules.applications.infrastructure.dependencies.infrastructure_dependencies import (
    get_application_repository,
    get_document_renderer,
    get_job_url_extractor,
)
from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.domain.entities.user_entity import User
from app.modules.jobs.infrastructure.dependencies.infrastructure_dependencies import (
    get_job_repository,
)
from app.shared.domain.pagination import Page, PageParams
from app.shared.infrastructure.uow import get_uow
from tests.api.test_jobs_and_filters_endpoints import FakeFilterRepository, FakeJobRepository
from tests.conftest import FakeClock, FakeUnitOfWork


class FakeDocumentRenderer:
    async def render_pdf(self, *, yaml_content: str, doc_type: DocumentType) -> bytes:
        _ = yaml_content, doc_type
        return b"%PDF-1.7\n%fake-pdf-bytes\n%%EOF"


class FakeApplicationRepository:
    def __init__(self) -> None:
        self.settings: dict[UUID, ApplicationSettings] = {}
        self.applications: dict[UUID, Application] = {}
        self.documents: dict[tuple[UUID, DocumentType], ApplicationDocument] = {}
        self.interviews: dict[UUID, ApplicationInterview] = {}
        self.events: list[ApplicationEvent] = []

    async def get_or_create_settings(
        self, user_id: UUID, *, default_candidate_name: str = ""
    ) -> ApplicationSettings:
        if user_id not in self.settings:
            self.settings[user_id] = ApplicationSettings(
                user_id=user_id, candidate_name=default_candidate_name
            )
        return self.settings[user_id]

    async def update_settings(self, settings: ApplicationSettings) -> ApplicationSettings:
        self.settings[settings.user_id] = settings
        return settings

    async def get_by_id(self, application_id: UUID, user_id: UUID) -> Application | None:
        app = self.applications.get(application_id)
        return app if app and app.user_id == user_id else None

    async def get_by_job_id(self, user_id: UUID, job_id: UUID) -> Application | None:
        for app in self.applications.values():
            if app.user_id == user_id and app.job_id == job_id:
                return app
        return None

    async def create(self, application: Application) -> Application:
        self.applications[application.id] = application
        return application

    async def update(self, application: Application) -> Application:
        self.applications[application.id] = application
        return application

    async def delete(self, application_id: UUID, user_id: UUID) -> bool:
        app = self.applications.get(application_id)
        if app and app.user_id == user_id:
            del self.applications[application_id]
            return True
        return False

    def _to_row(self, app: Application) -> ApplicationListRow:
        cv = self.documents.get((app.id, DocumentType.CV))
        cl = self.documents.get((app.id, DocumentType.COVER_LETTER))
        ints = [i for i in self.interviews.values() if i.application_id == app.id]
        return ApplicationListRow(
            application=app,
            company_logo_url=None,
            has_cv_yaml=cv is not None,
            has_cover_letter_yaml=cl is not None,
            cv_last_generated_at=cv.last_generated_at if cv else None,
            cover_letter_last_generated_at=cl.last_generated_at if cl else None,
            interview_count=len(ints),
        )

    async def list_applications(
        self,
        user_id: UUID,
        filters: ApplicationListFilters,
        params: PageParams,
    ) -> Page[ApplicationListRow]:
        rows = [
            self._to_row(a)
            for a in self.applications.values()
            if a.user_id == user_id
            and (filters.status is None or a.status == filters.status)
        ]
        return Page.create(items=rows, total=len(rows), params=params)

    async def get_board(
        self, user_id: UUID, *, include_closed: bool, now: datetime
    ) -> ApplicationBoardData:
        _ = include_closed, now
        counts = {s.value: 0 for s in ApplicationStatus}
        rows: list[ApplicationListRow] = []
        for a in self.applications.values():
            if a.user_id == user_id:
                counts[a.status.value] += 1
                rows.append(self._to_row(a))
        return ApplicationBoardData(
            counts_by_status=counts,
            total_active=len(rows),
            total_applied_ever=sum(1 for r in rows if r.application.applied_at is not None),
            overdue_follow_ups=0,
            upcoming_interviews=0,
            items=rows,
        )

    async def get_detail(
        self, application_id: UUID, user_id: UUID
    ) -> ApplicationDetailData | None:
        app = await self.get_by_id(application_id, user_id)
        if app is None:
            return None
        return ApplicationDetailData(
            application=app,
            company_logo_url=None,
            cv_document=self.documents.get((application_id, DocumentType.CV)),
            cover_letter_document=self.documents.get((application_id, DocumentType.COVER_LETTER)),
            interviews=[
                i for i in self.interviews.values() if i.application_id == application_id
            ],
            events=[e for e in self.events if e.application_id == application_id],
        )

    async def get_document(
        self, application_id: UUID, doc_type: DocumentType
    ) -> ApplicationDocument | None:
        return self.documents.get((application_id, doc_type))

    async def upsert_document(self, doc: ApplicationDocument) -> ApplicationDocument:
        key = (doc.application_id, doc.doc_type)
        prev = self.documents.get(key)
        doc.version = (prev.version + 1) if prev else 1
        self.documents[key] = doc
        return doc

    async def mark_document_generated(
        self, application_id: UUID, doc_type: DocumentType, now: datetime
    ) -> None:
        doc = self.documents.get((application_id, doc_type))
        if doc is not None:
            doc.last_generated_at = now

    async def create_interview(self, interview: ApplicationInterview) -> ApplicationInterview:
        self.interviews[interview.id] = interview
        return interview

    async def get_interview(
        self, interview_id: UUID, application_id: UUID
    ) -> ApplicationInterview | None:
        i = self.interviews.get(interview_id)
        return i if i and i.application_id == application_id else None

    async def update_interview(self, interview: ApplicationInterview) -> ApplicationInterview:
        self.interviews[interview.id] = interview
        return interview

    async def delete_interview(self, interview_id: UUID, application_id: UUID) -> bool:
        i = self.interviews.get(interview_id)
        if i and i.application_id == application_id:
            del self.interviews[interview_id]
            return True
        return False

    async def add_event(self, event: ApplicationEvent) -> ApplicationEvent:
        self.events.append(event)
        return event


class FakeJobUrlExtractor:
    async def extract(self, url: str) -> ExtractedJobUrlData:
        if "linkedin.com" in url:
            return ExtractedJobUrlData(
                fetched=False,
                partial=False,
                source_method="failed",
                job_url=url,
                warning="LinkedIn blocked automated access — please enter details manually.",
            )
        return ExtractedJobUrlData(
            fetched=True,
            partial=False,
            source_method="json_ld",
            job_url=url,
            company_name="Stripe",
            job_title="Backend Engineer",
            location_summary="Remote",
            work_mode="remote",
            job_description="Build payment APIs with Python and PostgreSQL.",
        )


@pytest.fixture
async def apps_client(
    test_settings: Settings,
    fake_clock: FakeClock,
    sample_user: User,
    jwt_service: JwtService,
) -> AsyncIterator[tuple[httpx.AsyncClient, dict[str, str], FakeJobRepository]]:
    app_repo = FakeApplicationRepository()
    job_repo = FakeJobRepository(FakeFilterRepository())
    uow = FakeUnitOfWork()

    app = create_app(settings=test_settings, clock=fake_clock)
    app.dependency_overrides[get_application_repository] = lambda: app_repo
    app.dependency_overrides[get_job_repository] = lambda: job_repo
    app.dependency_overrides[get_document_renderer] = lambda: FakeDocumentRenderer()
    app.dependency_overrides[get_job_url_extractor] = lambda: FakeJobUrlExtractor()
    app.dependency_overrides[get_uow] = lambda: uow

    access = jwt_service.create_access_token(
        sample_user.id, sample_user.username, sample_user.email
    )
    headers = {"Authorization": f"Bearer {access.token}"}

    async with httpx.AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        yield client, headers, job_repo

    app.dependency_overrides.clear()


async def test_applications_full_prepare_pdf_apply_and_interview_flow(
    apps_client: tuple[httpx.AsyncClient, dict[str, str], FakeJobRepository],
) -> None:
    client, headers, job_repo = apps_client
    job, _ = job_repo.seed_job(
        title="Backend Engineer",
        description_text="Build high-throughput FastAPI microservices.",
    )

    # 1. Configure settings (prompt template with [job_description] + candidate_name)
    upd_set = await client.put(
        "/api/v1/applications/settings",
        json={
            "candidate_name": "Fares Elsadek",
            "prompt_template": "Write CV & Cover Letter YAML for:\n[job_description]",
            "base_cv_yaml": None,
            "filename_pattern": "{candidate_name}_{job_title}_{company_name}_{doc_type}",
        },
        headers=headers,
    )
    assert upd_set.status_code == 200
    assert upd_set.json()["candidate_name"] == "Fares Elsadek"

    # 2. Start application from job -> status=preparing (idempotent on repeat)
    start1 = await client.post(f"/api/v1/applications/from-job/{job.id}", headers=headers)
    assert start1.status_code == 201
    app_id = start1.json()["application_id"]
    assert start1.json()["status"] == "preparing"
    assert start1.json()["created"] is True

    start2 = await client.post(f"/api/v1/applications/from-job/{job.id}", headers=headers)
    assert start2.json()["application_id"] == app_id
    assert start2.json()["created"] is False

    # 3. Get rendered prompt -> [job_description] substituted
    prompt_res = await client.get(f"/api/v1/applications/{app_id}/prompt", headers=headers)
    assert prompt_res.status_code == 200
    assert "Build high-throughput FastAPI microservices." in prompt_res.json()["rendered_prompt"]

    # 4. Save CV YAML and stream ephemeral PDF with custom filename
    save_cv = await client.put(
        f"/api/v1/applications/{app_id}/documents/cv",
        json={"yaml_content": "cv:\n  name: Fares Elsadek\n"},
        headers=headers,
    )
    assert save_cv.status_code == 200
    assert save_cv.json()["version"] == 1

    pdf_res = await client.post(
        f"/api/v1/applications/{app_id}/documents/cv/pdf",
        headers=headers,
    )
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"
    assert pdf_res.headers["cache-control"] == "no-store"
    assert (
        pdf_res.headers["content-disposition"]
        == 'attachment; filename="Fares_Elsadek_Backend_Engineer_Acme_Corp_CV.pdf"'
    )
    assert pdf_res.content.startswith(b"%PDF-")

    # 4b. Save plain-text Cover Letter and stream ephemeral PDF
    save_cl = await client.put(
        f"/api/v1/applications/{app_id}/documents/cover_letter",
        json={
            "yaml_content": (
                "Fares Elsadek\nCairo, Egypt\n\n"
                "Dear Hiring Team,\n\n"
                "I am excited to apply for Backend Engineer at Acme Corp.\n\n"
                "Best regards,\nFares Elsadek"
            )
        },
        headers=headers,
    )
    assert save_cl.status_code == 200
    assert save_cl.json()["version"] == 1

    cl_pdf_res = await client.post(
        f"/api/v1/applications/{app_id}/documents/cover_letter/pdf",
        headers=headers,
    )
    assert cl_pdf_res.status_code == 200
    assert cl_pdf_res.headers["content-type"] == "application/pdf"
    assert (
        cl_pdf_res.headers["content-disposition"]
        == 'attachment; filename="Fares_Elsadek_Backend_Engineer_Acme_Corp_Cover_Letter.pdf"'
    )
    assert cl_pdf_res.content.startswith(b"%PDF-")

    # 5. Mark as Applied -> sets applied_at & logs event
    apply_res = await client.patch(
        f"/api/v1/applications/{app_id}",
        json={"status": "applied"},
        headers=headers,
    )
    assert apply_res.status_code == 200
    assert apply_res.json()["status"] == "applied"
    assert apply_res.json()["applied_at"] is not None

    # 6. Add interview round & move to interview -> hired
    int_res = await client.post(
        f"/api/v1/applications/{app_id}/interviews",
        json={"round_name": "Backend System Design", "kind": "technical"},
        headers=headers,
    )
    assert int_res.status_code == 201
    interview_id = int_res.json()["id"]

    upd_int = await client.patch(
        f"/api/v1/applications/{app_id}/interviews/{interview_id}",
        json={"outcome": "passed", "notes": "Strong PostgreSQL design"},
        headers=headers,
    )
    assert upd_int.status_code == 200
    assert upd_int.json()["outcome"] == "passed"

    hired_res = await client.patch(
        f"/api/v1/applications/{app_id}",
        json={"status": "hired", "salary_offered": "EUR 75k"},
        headers=headers,
    )
    assert hired_res.status_code == 200
    assert hired_res.json()["status"] == "hired"

    # 7. Board reflects status counts
    board_res = await client.get("/api/v1/applications/board", headers=headers)
    assert board_res.status_code == 200
    assert board_res.json()["counts_by_status"]["hired"] == 1
    assert board_res.json()["total_applied_ever"] == 1


async def test_extract_url_endpoint_success_and_manual_fallback(
    apps_client: tuple[httpx.AsyncClient, dict[str, str], FakeJobRepository],
) -> None:
    client, headers, _ = apps_client

    ok = await client.post(
        "/api/v1/applications/extract-url",
        json={"url": "https://stripe.com/jobs/backend"},
        headers=headers,
    )
    assert ok.status_code == 200
    assert ok.json()["fetched"] is True
    assert ok.json()["company_name"] == "Stripe"
    assert "payment APIs" in ok.json()["job_description"]

    blocked = await client.post(
        "/api/v1/applications/extract-url",
        json={"url": "https://www.linkedin.com/jobs/view/12345/"},
        headers=headers,
    )
    assert blocked.status_code == 200
    assert blocked.json()["fetched"] is False
    assert "manually" in (blocked.json()["warning"] or "")


async def test_pdf_download_exposes_cors_filename_headers_and_falls_back_to_yaml_name(
    test_settings: Settings,
    fake_clock: FakeClock,
    sample_user: User,
    jwt_service: JwtService,
) -> None:
    app_repo = FakeApplicationRepository()
    job_repo = FakeJobRepository(FakeFilterRepository())
    uow = FakeUnitOfWork()
    cors_settings = test_settings.model_copy(
        update={"cors_origins": ["https://fitpath.pages.dev"]}
    )

    app = create_app(settings=cors_settings, clock=fake_clock)
    app.dependency_overrides[get_application_repository] = lambda: app_repo
    app.dependency_overrides[get_job_repository] = lambda: job_repo
    app.dependency_overrides[get_document_renderer] = lambda: FakeDocumentRenderer()
    app.dependency_overrides[get_uow] = lambda: uow

    access = jwt_service.create_access_token(
        sample_user.id, sample_user.username, sample_user.email
    )
    headers = {
        "Authorization": f"Bearer {access.token}",
        "Origin": "https://fitpath.pages.dev",
    }

    try:
        async with httpx.AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            # Save settings with empty candidate_name -> YAML cv.name must still populate filename
            await client.put(
                "/api/v1/applications/settings",
                json={
                    "candidate_name": "",
                    "prompt_template": "Prompt [job_description]",
                    "base_cv_yaml": "cv:\n  name: Fares Elsadek\n",
                    "filename_pattern": "{candidate_name}_{company_name}",
                },
                headers=headers,
            )

            test_pdf = await client.post(
                "/api/v1/applications/settings/test-cv-pdf",
                json={"yaml_content": "cv:\n  name: Fares Elsadek\n"},
                headers=headers,
            )
            assert test_pdf.status_code == 200
            assert test_pdf.headers["x-document-filename"] == "Fares_Elsadek_Base_CV.pdf"
            exposed = {
                h.strip().lower()
                for h in test_pdf.headers.get("access-control-expose-headers", "").split(",")
                if h.strip()
            }
            assert "x-document-filename" in exposed
            assert "content-disposition" in exposed
    finally:
        app.dependency_overrides.clear()

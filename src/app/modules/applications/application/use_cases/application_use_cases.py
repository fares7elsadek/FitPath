from datetime import datetime
from uuid import UUID

import yaml

from app.modules.applications.domain.entities.application_entity import (
    DEFAULT_FILENAME_PATTERN,
    Application,
    ApplicationDocument,
    ApplicationEvent,
    ApplicationEventType,
    ApplicationInterview,
    ApplicationSettings,
    ApplicationStatus,
    DocumentType,
    InterviewKind,
    InterviewOutcome,
)
from app.modules.applications.domain.repository.application_repository import (
    ApplicationBoardData,
    ApplicationDetailData,
    ApplicationListFilters,
    ApplicationListRow,
    ApplicationRepository,
)
from app.modules.applications.domain.services.document_renderer import DocumentRenderer
from app.modules.applications.domain.services.filename_builder import build_pdf_filename
from app.modules.applications.domain.services.job_url_extractor import (
    ExtractedJobUrlData,
    JobUrlExtractor,
)
from app.modules.applications.domain.services.prompt_renderer import (
    PromptContext,
    render_prompt,
)
from app.modules.applications.domain.services.yaml_validator import validate_document_yaml
from app.modules.jobs.domain.repository.job_repository import JobRepository
from app.shared.domain.clock import Clock, SystemClock
from app.shared.domain.exceptions import NotFoundException, ValidationException
from app.shared.domain.pagination import Page, PageParams
from app.shared.domain.uow import UnitOfWork


def _extract_yaml_candidate_name(yaml_text: str) -> str:
    """Extract `cv.name` or `cover_letter.sender_name` from YAML as a filename fallback."""
    try:
        parsed = yaml.safe_load(yaml_text)
    except yaml.YAMLError:
        return ""
    if not isinstance(parsed, dict):
        return ""
    cv_block = parsed.get("cv")
    if isinstance(cv_block, dict):
        cv_name = cv_block.get("name")
        if isinstance(cv_name, str):
            return cv_name.strip()
    cl_block = parsed.get("cover_letter")
    if isinstance(cl_block, dict):
        sender_name = cl_block.get("sender_name")
        if isinstance(sender_name, str):
            return sender_name.strip()
    return ""


def _format_job_locations(locations_raw: list[dict[str, object]], countries: list[str]) -> str | None:
    raw_names = [str(item.get("raw", "")).strip() for item in locations_raw if item.get("raw")]
    if raw_names:
        return " · ".join(raw_names[:3])
    if countries:
        return ", ".join(countries)
    return None


class ApplicationService:
    def __init__(
        self,
        *,
        app_repo: ApplicationRepository,
        job_repo: JobRepository,
        renderer: DocumentRenderer,
        uow: UnitOfWork,
        clock: Clock | None = None,
        url_extractor: JobUrlExtractor | None = None,
    ) -> None:
        self.app_repo = app_repo
        self.job_repo = job_repo
        self.renderer = renderer
        self.uow = uow
        self.clock: Clock = clock or SystemClock()
        self.url_extractor = url_extractor

    async def extract_job_from_url(self, url: str) -> ExtractedJobUrlData:
        if self.url_extractor is None:
            return ExtractedJobUrlData(
                fetched=False,
                partial=False,
                source_method="failed",
                job_url=url.strip(),
                warning="URL extraction is unavailable; please enter the job details manually.",
            )
        return await self.url_extractor.extract(url)

    # ---------- Settings ----------

    async def get_settings(
        self, user_id: UUID, *, default_candidate_name: str = ""
    ) -> ApplicationSettings:
        settings = await self.app_repo.get_or_create_settings(
            user_id, default_candidate_name=default_candidate_name
        )
        await self.uow.commit()
        return settings

    async def update_settings(
        self,
        user_id: UUID,
        *,
        candidate_name: str,
        prompt_template: str,
        base_cv_yaml: str | None,
        filename_pattern: str,
    ) -> ApplicationSettings:
        cleaned_base_cv: str | None = None
        if base_cv_yaml and base_cv_yaml.strip():
            validated = validate_document_yaml(base_cv_yaml, DocumentType.CV)
            cleaned_base_cv = validated.cleaned_yaml

        current = await self.app_repo.get_or_create_settings(user_id)
        now = self.clock.now()
        current.candidate_name = candidate_name.strip()
        current.prompt_template = prompt_template.strip()
        current.base_cv_yaml = cleaned_base_cv
        current.filename_pattern = filename_pattern.strip() or DEFAULT_FILENAME_PATTERN
        current.updated_at = now
        saved = await self.app_repo.update_settings(current)
        await self.uow.commit()
        return saved

    async def test_render_base_cv(
        self,
        user_id: UUID,
        *,
        yaml_override: str | None = None,
        default_candidate_name: str = "",
    ) -> tuple[bytes, str]:
        settings = await self.app_repo.get_or_create_settings(
            user_id, default_candidate_name=default_candidate_name
        )
        yaml_text = (yaml_override or "").strip() or (settings.base_cv_yaml or "").strip()
        if not yaml_text:
            raise ValidationException("Provide or save a Base CV YAML before test rendering.")

        pdf_bytes = await self.renderer.render_pdf(
            yaml_content=yaml_text,
            doc_type=DocumentType.CV,
        )
        resolved_name = (
            settings.candidate_name.strip()
            or _extract_yaml_candidate_name(yaml_text)
            or default_candidate_name.strip()
            or "Candidate"
        )
        filename = build_pdf_filename(
            pattern="{candidate_name}_Base_{doc_type}",
            candidate_name=resolved_name,
            job_title="Base",
            company_name="CV",
            doc_type=DocumentType.CV,
        )
        return pdf_bytes, filename

    # ---------- Applications CRUD ----------

    async def start_from_job(
        self,
        *,
        user_id: UUID,
        job_id: UUID,
        default_candidate_name: str = "",
    ) -> tuple[Application, bool]:
        """Idempotently start preparing an application from a canonical job.

        Returns ``(application, created)``.
        """
        existing = await self.app_repo.get_by_job_id(user_id, job_id)
        if existing is not None:
            return existing, False

        detail = await self.job_repo.get_job_detail(job_id)
        if detail is None:
            raise NotFoundException("Job", str(job_id))

        now = self.clock.now()
        primary = detail.primary_posting
        loc_summary = _format_job_locations(
            primary.locations_raw if primary else [],
            detail.job.countries,
        )

        app = Application(
            user_id=user_id,
            job_id=detail.job.id,
            company_id=detail.job.company_id,
            company_name=detail.company_name or "Unknown Company",
            job_title=detail.job.title,
            job_url=(primary.apply_url or primary.posting_url) if primary else None,
            location_summary=loc_summary,
            work_mode=detail.job.work_mode,
            job_description=primary.description_text if primary else "",
            status=ApplicationStatus.PREPARING,
            status_changed_at=now,
            created_at=now,
            updated_at=now,
        )
        created = await self.app_repo.create(app)

        # Pre-populate CV YAML from Base CV if the user has configured one
        settings = await self.app_repo.get_or_create_settings(
            user_id, default_candidate_name=default_candidate_name
        )
        if settings.base_cv_yaml:
            await self.app_repo.upsert_document(
                ApplicationDocument(
                    application_id=created.id,
                    doc_type=DocumentType.CV,
                    yaml_content=settings.base_cv_yaml,
                    created_at=now,
                    updated_at=now,
                )
            )

        await self.app_repo.add_event(
            ApplicationEvent(
                application_id=created.id,
                event_type=ApplicationEventType.CREATED,
                to_status=created.status.value,
                message=f"Started preparing application for {created.job_title} at {created.company_name}.",
                created_at=now,
            )
        )
        await self.uow.commit()
        return created, True

    async def create_manual(
        self,
        *,
        user_id: UUID,
        company_name: str,
        job_title: str,
        job_url: str | None = None,
        location_summary: str | None = None,
        work_mode: str | None = None,
        job_description: str = "",
        status: ApplicationStatus = ApplicationStatus.PREPARING,
        notes: str | None = None,
        default_candidate_name: str = "",
    ) -> Application:
        now = self.clock.now()
        applied_at = now if status == ApplicationStatus.APPLIED else None
        app = Application(
            user_id=user_id,
            company_name=company_name.strip(),
            job_title=job_title.strip(),
            job_url=job_url.strip() if job_url and job_url.strip() else None,
            location_summary=(
                location_summary.strip() if location_summary and location_summary.strip() else None
            ),
            work_mode=work_mode.strip().lower() if work_mode and work_mode.strip() else None,
            job_description=job_description.strip(),
            status=status,
            applied_at=applied_at,
            notes=notes.strip() if notes and notes.strip() else None,
            status_changed_at=now,
            created_at=now,
            updated_at=now,
        )
        created = await self.app_repo.create(app)

        settings = await self.app_repo.get_or_create_settings(
            user_id, default_candidate_name=default_candidate_name
        )
        if settings.base_cv_yaml:
            await self.app_repo.upsert_document(
                ApplicationDocument(
                    application_id=created.id,
                    doc_type=DocumentType.CV,
                    yaml_content=settings.base_cv_yaml,
                    created_at=now,
                    updated_at=now,
                )
            )

        await self.app_repo.add_event(
            ApplicationEvent(
                application_id=created.id,
                event_type=ApplicationEventType.CREATED,
                to_status=created.status.value,
                message=f"Created manual application for {created.job_title} at {created.company_name}.",
                created_at=now,
            )
        )
        await self.uow.commit()
        return created

    async def list_applications(
        self,
        user_id: UUID,
        filters: ApplicationListFilters,
        params: PageParams,
    ) -> Page[ApplicationListRow]:
        return await self.app_repo.list_applications(user_id, filters, params)

    async def get_board(
        self, user_id: UUID, *, include_closed: bool = False
    ) -> ApplicationBoardData:
        return await self.app_repo.get_board(
            user_id, include_closed=include_closed, now=self.clock.now()
        )

    async def get_detail(self, application_id: UUID, user_id: UUID) -> ApplicationDetailData:
        detail = await self.app_repo.get_detail(application_id, user_id)
        if detail is None:
            raise NotFoundException("Application", str(application_id))
        return detail

    async def update_application(
        self,
        *,
        application_id: UUID,
        user_id: UUID,
        fields_set: set[str],
        status: ApplicationStatus | None = None,
        status_note: str | None = None,
        company_name: str | None = None,
        job_title: str | None = None,
        job_url: str | None = None,
        location_summary: str | None = None,
        work_mode: str | None = None,
        job_description: str | None = None,
        applied_at: datetime | None = None,
        next_follow_up_at: datetime | None = None,
        recruiter_name: str | None = None,
        recruiter_email: str | None = None,
        recruiter_url: str | None = None,
        salary_expected: str | None = None,
        salary_offered: str | None = None,
        notes: str | None = None,
    ) -> Application:
        app = await self.app_repo.get_by_id(application_id, user_id)
        if app is None:
            raise NotFoundException("Application", str(application_id))

        now = self.clock.now()
        prev_status = app.status

        if "company_name" in fields_set and company_name is not None:
            app.company_name = company_name.strip()
        if "job_title" in fields_set and job_title is not None:
            app.job_title = job_title.strip()
        if "job_url" in fields_set:
            app.job_url = job_url.strip() if job_url and job_url.strip() else None
        if "location_summary" in fields_set:
            app.location_summary = (
                location_summary.strip() if location_summary and location_summary.strip() else None
            )
        if "work_mode" in fields_set:
            app.work_mode = work_mode.strip().lower() if work_mode and work_mode.strip() else None
        if "job_description" in fields_set and job_description is not None:
            app.job_description = job_description
        if "applied_at" in fields_set:
            app.applied_at = applied_at
        if "next_follow_up_at" in fields_set:
            app.next_follow_up_at = next_follow_up_at
        if "recruiter_name" in fields_set:
            app.recruiter_name = (
                recruiter_name.strip() if recruiter_name and recruiter_name.strip() else None
            )
        if "recruiter_email" in fields_set:
            app.recruiter_email = (
                recruiter_email.strip() if recruiter_email and recruiter_email.strip() else None
            )
        if "recruiter_url" in fields_set:
            app.recruiter_url = (
                recruiter_url.strip() if recruiter_url and recruiter_url.strip() else None
            )
        if "salary_expected" in fields_set:
            app.salary_expected = (
                salary_expected.strip() if salary_expected and salary_expected.strip() else None
            )
        if "salary_offered" in fields_set:
            app.salary_offered = (
                salary_offered.strip() if salary_offered and salary_offered.strip() else None
            )
        if "notes" in fields_set:
            app.notes = notes.strip() if notes and notes.strip() else None

        if "status" in fields_set and status is not None and status != prev_status:
            app.status = status
            app.status_changed_at = now
            if status == ApplicationStatus.APPLIED and app.applied_at is None:
                app.applied_at = now
            await self.app_repo.add_event(
                ApplicationEvent(
                    application_id=app.id,
                    event_type=ApplicationEventType.STATUS_CHANGED,
                    from_status=prev_status.value,
                    to_status=status.value,
                    message=(
                        status_note.strip()
                        if status_note and status_note.strip()
                        else f"Moved from {prev_status.value.replace('_', ' ')} to {status.value.replace('_', ' ')}."
                    ),
                    created_at=now,
                )
            )

        app.updated_at = now
        updated = await self.app_repo.update(app)
        await self.uow.commit()
        return updated

    async def delete_application(self, application_id: UUID, user_id: UUID) -> None:
        deleted = await self.app_repo.delete(application_id, user_id)
        if not deleted:
            raise NotFoundException("Application", str(application_id))
        await self.uow.commit()

    # ---------- Prompt & Documents (YAML + Ephemeral PDF) ----------

    async def get_rendered_prompt(
        self,
        *,
        application_id: UUID,
        user_id: UUID,
        default_candidate_name: str = "",
    ) -> tuple[str, str]:
        """Return ``(rendered_prompt, template_used)`` with ``[job_description]`` substituted."""
        app = await self.app_repo.get_by_id(application_id, user_id)
        if app is None:
            raise NotFoundException("Application", str(application_id))

        settings = await self.app_repo.get_or_create_settings(
            user_id, default_candidate_name=default_candidate_name
        )
        await self.uow.commit()

        rendered = render_prompt(
            settings.prompt_template,
            PromptContext(
                job_description=app.job_description,
                job_title=app.job_title,
                company_name=app.company_name,
                location=app.location_summary or "",
                work_mode=app.work_mode or "",
                apply_url=app.job_url or "",
                candidate_name=settings.candidate_name or default_candidate_name,
                base_cv_yaml=settings.base_cv_yaml or "",
            ),
        )
        return rendered, settings.prompt_template

    async def save_document_yaml(
        self,
        *,
        application_id: UUID,
        user_id: UUID,
        doc_type: DocumentType,
        yaml_content: str,
    ) -> ApplicationDocument:
        app = await self.app_repo.get_by_id(application_id, user_id)
        if app is None:
            raise NotFoundException("Application", str(application_id))

        validated = validate_document_yaml(yaml_content, doc_type)
        now = self.clock.now()
        saved = await self.app_repo.upsert_document(
            ApplicationDocument(
                application_id=application_id,
                doc_type=doc_type,
                yaml_content=validated.cleaned_yaml,
                created_at=now,
                updated_at=now,
            )
        )
        label = "CV YAML" if doc_type == DocumentType.CV else "Cover Letter text"
        await self.app_repo.add_event(
            ApplicationEvent(
                application_id=application_id,
                event_type=ApplicationEventType.YAML_SAVED,
                message=f"Saved {label} (v{saved.version}).",
                created_at=now,
            )
        )
        await self.uow.commit()
        return saved

    async def generate_document_pdf(
        self,
        *,
        application_id: UUID,
        user_id: UUID,
        doc_type: DocumentType,
        yaml_override: str | None = None,
        save_yaml: bool = True,
        default_candidate_name: str = "",
    ) -> tuple[bytes, str]:
        """Compile YAML ephemerally into PDF bytes and return ``(pdf_bytes, filename)``.

        Never persists PDFs to the server filesystem.
        """
        app = await self.app_repo.get_by_id(application_id, user_id)
        if app is None:
            raise NotFoundException("Application", str(application_id))

        yaml_text: str | None = None
        if yaml_override is not None and yaml_override.strip():
            yaml_text = yaml_override
        else:
            existing = await self.app_repo.get_document(application_id, doc_type)
            if existing is not None:
                yaml_text = existing.yaml_content

        if not yaml_text or not yaml_text.strip():
            label = "CV YAML" if doc_type == DocumentType.CV else "Cover Letter text"
            raise ValidationException(
                f"No {label} provided or saved for this application."
            )

        # Validate & compile ephemerally BEFORE mutating DB so invalid YAML never saves bad state
        validated = validate_document_yaml(yaml_text, doc_type)
        pdf_bytes = await self.renderer.render_pdf(
            yaml_content=validated.cleaned_yaml,
            doc_type=doc_type,
        )

        settings = await self.app_repo.get_or_create_settings(
            user_id, default_candidate_name=default_candidate_name
        )
        now = self.clock.now()

        if yaml_override is not None and yaml_override.strip() and save_yaml:
            await self.app_repo.upsert_document(
                ApplicationDocument(
                    application_id=application_id,
                    doc_type=doc_type,
                    yaml_content=validated.cleaned_yaml,
                    created_at=now,
                    updated_at=now,
                )
            )
        await self.app_repo.mark_document_generated(application_id, doc_type, now)

        fallback_cv_name = ""
        if not settings.candidate_name.strip():
            if doc_type == DocumentType.CV:
                fallback_cv_name = _extract_yaml_candidate_name(validated.cleaned_yaml)
            else:
                cv_doc = await self.app_repo.get_document(application_id, DocumentType.CV)
                if cv_doc is not None:
                    fallback_cv_name = _extract_yaml_candidate_name(cv_doc.yaml_content)
                elif settings.base_cv_yaml:
                    fallback_cv_name = _extract_yaml_candidate_name(settings.base_cv_yaml)

        resolved_candidate_name = (
            settings.candidate_name.strip()
            or fallback_cv_name
            or default_candidate_name.strip()
        )
        filename = build_pdf_filename(
            pattern=settings.filename_pattern,
            candidate_name=resolved_candidate_name,
            job_title=app.job_title,
            company_name=app.company_name,
            doc_type=doc_type,
        )
        label = "CV" if doc_type == DocumentType.CV else "Cover Letter"
        await self.app_repo.add_event(
            ApplicationEvent(
                application_id=application_id,
                event_type=ApplicationEventType.PDF_GENERATED,
                message=f"Generated & downloaded {label} PDF ({filename}).",
                created_at=now,
            )
        )
        await self.uow.commit()
        return pdf_bytes, filename

    # ---------- Interviews & Timeline Notes ----------

    async def add_interview(
        self,
        *,
        application_id: UUID,
        user_id: UUID,
        round_name: str,
        kind: InterviewKind,
        scheduled_at: datetime | None = None,
        interviewer_name: str | None = None,
        meeting_url: str | None = None,
        outcome: InterviewOutcome = InterviewOutcome.PENDING,
        notes: str | None = None,
    ) -> ApplicationInterview:
        app = await self.app_repo.get_by_id(application_id, user_id)
        if app is None:
            raise NotFoundException("Application", str(application_id))

        now = self.clock.now()
        created = await self.app_repo.create_interview(
            ApplicationInterview(
                application_id=application_id,
                round_name=round_name.strip(),
                kind=kind,
                scheduled_at=scheduled_at,
                interviewer_name=(
                    interviewer_name.strip()
                    if interviewer_name and interviewer_name.strip()
                    else None
                ),
                meeting_url=meeting_url.strip() if meeting_url and meeting_url.strip() else None,
                outcome=outcome,
                notes=notes.strip() if notes and notes.strip() else None,
                created_at=now,
                updated_at=now,
            )
        )
        await self.app_repo.add_event(
            ApplicationEvent(
                application_id=application_id,
                event_type=ApplicationEventType.INTERVIEW_ADDED,
                message=f"Added {kind.value} round: {created.round_name}.",
                created_at=now,
            )
        )
        await self.uow.commit()
        return created

    async def update_interview(
        self,
        *,
        application_id: UUID,
        interview_id: UUID,
        user_id: UUID,
        fields_set: set[str],
        round_name: str | None = None,
        kind: InterviewKind | None = None,
        scheduled_at: datetime | None = None,
        interviewer_name: str | None = None,
        meeting_url: str | None = None,
        outcome: InterviewOutcome | None = None,
        notes: str | None = None,
    ) -> ApplicationInterview:
        app = await self.app_repo.get_by_id(application_id, user_id)
        if app is None:
            raise NotFoundException("Application", str(application_id))

        interview = await self.app_repo.get_interview(interview_id, application_id)
        if interview is None:
            raise NotFoundException("ApplicationInterview", str(interview_id))

        now = self.clock.now()
        if "round_name" in fields_set and round_name is not None:
            interview.round_name = round_name.strip()
        if "kind" in fields_set and kind is not None:
            interview.kind = kind
        if "scheduled_at" in fields_set:
            interview.scheduled_at = scheduled_at
        if "interviewer_name" in fields_set:
            interview.interviewer_name = (
                interviewer_name.strip() if interviewer_name and interviewer_name.strip() else None
            )
        if "meeting_url" in fields_set:
            interview.meeting_url = (
                meeting_url.strip() if meeting_url and meeting_url.strip() else None
            )
        if "outcome" in fields_set and outcome is not None:
            interview.outcome = outcome
        if "notes" in fields_set:
            interview.notes = notes.strip() if notes and notes.strip() else None

        interview.updated_at = now
        updated = await self.app_repo.update_interview(interview)
        await self.app_repo.add_event(
            ApplicationEvent(
                application_id=application_id,
                event_type=ApplicationEventType.INTERVIEW_UPDATED,
                message=f"Updated round '{updated.round_name}' (outcome: {updated.outcome.value}).",
                created_at=now,
            )
        )
        await self.uow.commit()
        return updated

    async def delete_interview(
        self, *, application_id: UUID, interview_id: UUID, user_id: UUID
    ) -> None:
        app = await self.app_repo.get_by_id(application_id, user_id)
        if app is None:
            raise NotFoundException("Application", str(application_id))

        deleted = await self.app_repo.delete_interview(interview_id, application_id)
        if not deleted:
            raise NotFoundException("ApplicationInterview", str(interview_id))
        await self.uow.commit()

    async def add_note(
        self, *, application_id: UUID, user_id: UUID, message: str
    ) -> ApplicationEvent:
        app = await self.app_repo.get_by_id(application_id, user_id)
        if app is None:
            raise NotFoundException("Application", str(application_id))

        now = self.clock.now()
        event = await self.app_repo.add_event(
            ApplicationEvent(
                application_id=application_id,
                event_type=ApplicationEventType.NOTE_ADDED,
                message=message.strip(),
                created_at=now,
            )
        )
        await self.uow.commit()
        return event

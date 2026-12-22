from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.applications.domain.entities.application_entity import (
    DEFAULT_FILENAME_PATTERN,
    DEFAULT_PROMPT_TEMPLATE,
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
)
from app.modules.applications.infrastructure.models.application_model import (
    ApplicationDocumentModel,
    ApplicationEventModel,
    ApplicationInterviewModel,
    ApplicationModel,
    ApplicationSettingsModel,
)
from app.modules.companies.infrastructure.models.company_model import CompanyModel
from app.shared.domain.pagination import Page, PageParams

_CLOSED_STATUSES = frozenset(
    {
        ApplicationStatus.REJECTED.value,
        ApplicationStatus.WITHDRAWN.value,
        ApplicationStatus.GHOSTED.value,
        ApplicationStatus.ARCHIVED.value,
    }
)


class SqlAlchemyApplicationRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    @staticmethod
    def _to_settings(m: ApplicationSettingsModel) -> ApplicationSettings:
        return ApplicationSettings(
            id=m.id,
            user_id=m.user_id,
            candidate_name=m.candidate_name,
            prompt_template=m.prompt_template,
            base_cv_yaml=m.base_cv_yaml,
            filename_pattern=m.filename_pattern,
            created_at=m.created_at,
            updated_at=m.updated_at,
        )

    @staticmethod
    def _to_application(m: ApplicationModel) -> Application:
        return Application(
            id=m.id,
            user_id=m.user_id,
            job_id=m.job_id,
            company_id=m.company_id,
            company_name=m.company_name,
            job_title=m.job_title,
            job_url=m.job_url,
            location_summary=m.location_summary,
            work_mode=m.work_mode,
            job_description=m.job_description,
            status=ApplicationStatus(m.status),
            applied_at=m.applied_at,
            next_follow_up_at=m.next_follow_up_at,
            recruiter_name=m.recruiter_name,
            recruiter_email=m.recruiter_email,
            recruiter_url=m.recruiter_url,
            salary_expected=m.salary_expected,
            salary_offered=m.salary_offered,
            notes=m.notes,
            status_changed_at=m.status_changed_at,
            created_at=m.created_at,
            updated_at=m.updated_at,
        )

    @staticmethod
    def _to_document(m: ApplicationDocumentModel) -> ApplicationDocument:
        return ApplicationDocument(
            id=m.id,
            application_id=m.application_id,
            doc_type=DocumentType(m.doc_type),
            yaml_content=m.yaml_content,
            version=m.version,
            last_generated_at=m.last_generated_at,
            created_at=m.created_at,
            updated_at=m.updated_at,
        )

    @staticmethod
    def _to_interview(m: ApplicationInterviewModel) -> ApplicationInterview:
        return ApplicationInterview(
            id=m.id,
            application_id=m.application_id,
            round_name=m.round_name,
            kind=InterviewKind(m.kind),
            scheduled_at=m.scheduled_at,
            interviewer_name=m.interviewer_name,
            meeting_url=m.meeting_url,
            outcome=InterviewOutcome(m.outcome),
            notes=m.notes,
            created_at=m.created_at,
            updated_at=m.updated_at,
        )

    @staticmethod
    def _to_event(m: ApplicationEventModel) -> ApplicationEvent:
        return ApplicationEvent(
            id=m.id,
            application_id=m.application_id,
            event_type=ApplicationEventType(m.event_type),
            from_status=m.from_status,
            to_status=m.to_status,
            message=m.message,
            created_at=m.created_at,
        )

    async def get_or_create_settings(
        self, user_id: UUID, *, default_candidate_name: str = ""
    ) -> ApplicationSettings:
        stmt = select(ApplicationSettingsModel).where(ApplicationSettingsModel.user_id == user_id)
        existing = (await self.session.execute(stmt)).scalar_one_or_none()
        if existing is not None:
            return self._to_settings(existing)

        now = datetime.now(UTC)
        defaults = ApplicationSettings(
            user_id=user_id,
            candidate_name=default_candidate_name,
            prompt_template=DEFAULT_PROMPT_TEMPLATE,
            filename_pattern=DEFAULT_FILENAME_PATTERN,
            created_at=now,
            updated_at=now,
        )
        ins = (
            pg_insert(ApplicationSettingsModel)
            .values(
                id=defaults.id,
                user_id=user_id,
                candidate_name=defaults.candidate_name,
                prompt_template=defaults.prompt_template,
                base_cv_yaml=None,
                filename_pattern=defaults.filename_pattern,
                created_at=now,
                updated_at=now,
            )
            .on_conflict_do_nothing(constraint="uq_application_settings_user_id")
        )
        await self.session.execute(ins)
        await self.session.flush()
        created = (await self.session.execute(stmt)).scalar_one()
        return self._to_settings(created)

    async def update_settings(self, settings: ApplicationSettings) -> ApplicationSettings:
        stmt = select(ApplicationSettingsModel).where(
            ApplicationSettingsModel.user_id == settings.user_id
        )
        model = (await self.session.execute(stmt)).scalar_one_or_none()
        if model is None:
            await self.get_or_create_settings(
                settings.user_id, default_candidate_name=settings.candidate_name
            )
            model = (await self.session.execute(stmt)).scalar_one()

        model.candidate_name = settings.candidate_name
        model.prompt_template = settings.prompt_template
        model.base_cv_yaml = settings.base_cv_yaml
        model.filename_pattern = settings.filename_pattern
        model.updated_at = settings.updated_at
        await self.session.flush()
        return self._to_settings(model)

    async def get_by_id(self, application_id: UUID, user_id: UUID) -> Application | None:
        stmt = select(ApplicationModel).where(
            ApplicationModel.id == application_id,
            ApplicationModel.user_id == user_id,
        )
        model = (await self.session.execute(stmt)).scalar_one_or_none()
        return self._to_application(model) if model is not None else None

    async def get_by_job_id(self, user_id: UUID, job_id: UUID) -> Application | None:
        stmt = select(ApplicationModel).where(
            ApplicationModel.user_id == user_id,
            ApplicationModel.job_id == job_id,
        )
        model = (await self.session.execute(stmt)).scalar_one_or_none()
        return self._to_application(model) if model is not None else None

    async def create(self, application: Application) -> Application:
        model = ApplicationModel(
            id=application.id,
            user_id=application.user_id,
            job_id=application.job_id,
            company_id=application.company_id,
            company_name=application.company_name,
            job_title=application.job_title,
            job_url=application.job_url,
            location_summary=application.location_summary,
            work_mode=application.work_mode,
            job_description=application.job_description,
            status=application.status.value,
            applied_at=application.applied_at,
            next_follow_up_at=application.next_follow_up_at,
            recruiter_name=application.recruiter_name,
            recruiter_email=application.recruiter_email,
            recruiter_url=application.recruiter_url,
            salary_expected=application.salary_expected,
            salary_offered=application.salary_offered,
            notes=application.notes,
            status_changed_at=application.status_changed_at,
            created_at=application.created_at,
            updated_at=application.updated_at,
        )
        self.session.add(model)
        await self.session.flush()
        return self._to_application(model)

    async def update(self, application: Application) -> Application:
        model = await self.session.get(ApplicationModel, application.id)
        if model is None:
            return await self.create(application)
        model.company_name = application.company_name
        model.job_title = application.job_title
        model.job_url = application.job_url
        model.location_summary = application.location_summary
        model.work_mode = application.work_mode
        model.job_description = application.job_description
        model.status = application.status.value
        model.applied_at = application.applied_at
        model.next_follow_up_at = application.next_follow_up_at
        model.recruiter_name = application.recruiter_name
        model.recruiter_email = application.recruiter_email
        model.recruiter_url = application.recruiter_url
        model.salary_expected = application.salary_expected
        model.salary_offered = application.salary_offered
        model.notes = application.notes
        model.status_changed_at = application.status_changed_at
        model.updated_at = application.updated_at
        await self.session.flush()
        return self._to_application(model)

    async def delete(self, application_id: UUID, user_id: UUID) -> bool:
        res = await self.session.execute(
            delete(ApplicationModel).where(
                ApplicationModel.id == application_id,
                ApplicationModel.user_id == user_id,
            )
        )
        return (res.rowcount or 0) > 0  # type: ignore[attr-defined]

    async def _hydrate_list_rows(
        self, app_rows: list[tuple[ApplicationModel, str | None]]
    ) -> list[ApplicationListRow]:
        if not app_rows:
            return []
        app_ids = [m.id for m, _ in app_rows]

        doc_rows = (
            await self.session.execute(
                select(
                    ApplicationDocumentModel.application_id,
                    ApplicationDocumentModel.doc_type,
                    ApplicationDocumentModel.last_generated_at,
                ).where(ApplicationDocumentModel.application_id.in_(app_ids))
            )
        ).all()
        doc_map: dict[UUID, dict[str, datetime | None]] = {}
        for aid, dtype, gen_at in doc_rows:
            doc_map.setdefault(aid, {})[str(dtype)] = gen_at

        int_rows = (
            await self.session.execute(
                select(
                    ApplicationInterviewModel.application_id,
                    func.count(),
                )
                .where(ApplicationInterviewModel.application_id.in_(app_ids))
                .group_by(ApplicationInterviewModel.application_id)
            )
        ).all()
        int_counts = {aid: int(cnt) for aid, cnt in int_rows}

        result: list[ApplicationListRow] = []
        for model, logo_url in app_rows:
            docs = doc_map.get(model.id, {})
            result.append(
                ApplicationListRow(
                    application=self._to_application(model),
                    company_logo_url=logo_url,
                    has_cv_yaml=DocumentType.CV.value in docs,
                    has_cover_letter_yaml=DocumentType.COVER_LETTER.value in docs,
                    cv_last_generated_at=docs.get(DocumentType.CV.value),
                    cover_letter_last_generated_at=docs.get(DocumentType.COVER_LETTER.value),
                    interview_count=int_counts.get(model.id, 0),
                )
            )
        return result

    async def list_applications(
        self,
        user_id: UUID,
        filters: ApplicationListFilters,
        params: PageParams,
    ) -> Page[ApplicationListRow]:
        base = (
            select(ApplicationModel, CompanyModel.logo_url)
            .outerjoin(CompanyModel, ApplicationModel.company_id == CompanyModel.id)
            .where(ApplicationModel.user_id == user_id)
        )

        conds: list[Any] = []
        if filters.status is not None:
            conds.append(ApplicationModel.status == filters.status.value)
        elif not filters.include_archived:
            conds.append(ApplicationModel.status != ApplicationStatus.ARCHIVED.value)

        if filters.query:
            like = f"%{filters.query.strip()}%"
            conds.append(
                or_(
                    ApplicationModel.job_title.ilike(like),
                    ApplicationModel.company_name.ilike(like),
                )
            )
        if filters.has_follow_up is True:
            conds.append(ApplicationModel.next_follow_up_at.is_not(None))
        elif filters.has_follow_up is False:
            conds.append(ApplicationModel.next_follow_up_at.is_(None))

        if conds:
            base = base.where(*conds)

        total = int(
            (await self.session.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
        )

        if filters.sort == "applied":
            order_cols: tuple[Any, ...] = (
                ApplicationModel.applied_at.desc().nulls_last(),
                ApplicationModel.updated_at.desc(),
            )
        elif filters.sort == "follow_up":
            order_cols = (
                ApplicationModel.next_follow_up_at.asc().nulls_last(),
                ApplicationModel.updated_at.desc(),
            )
        elif filters.sort == "company":
            order_cols = (
                ApplicationModel.company_name.asc(),
                ApplicationModel.updated_at.desc(),
            )
        else:
            order_cols = (ApplicationModel.updated_at.desc(), ApplicationModel.id.desc())

        raw_rows = (
            await self.session.execute(
                base.order_by(*order_cols).limit(params.size).offset(params.offset)
            )
        ).all()
        items = await self._hydrate_list_rows([(r[0], r[1]) for r in raw_rows])
        return Page.create(items=items, total=total, params=params)

    async def get_board(
        self,
        user_id: UUID,
        *,
        include_closed: bool,
        now: datetime,
    ) -> ApplicationBoardData:
        count_rows = (
            await self.session.execute(
                select(ApplicationModel.status, func.count())
                .where(ApplicationModel.user_id == user_id)
                .group_by(ApplicationModel.status)
            )
        ).all()
        counts_by_status = {s.value: 0 for s in ApplicationStatus}
        for st, cnt in count_rows:
            counts_by_status[str(st)] = int(cnt)

        total_active = sum(
            cnt for st, cnt in counts_by_status.items() if st not in _CLOSED_STATUSES
        )
        total_applied_ever = int(
            (
                await self.session.execute(
                    select(func.count())
                    .select_from(ApplicationModel)
                    .where(
                        ApplicationModel.user_id == user_id,
                        ApplicationModel.applied_at.is_not(None),
                    )
                )
            ).scalar_one()
        )
        overdue_follow_ups = int(
            (
                await self.session.execute(
                    select(func.count())
                    .select_from(ApplicationModel)
                    .where(
                        ApplicationModel.user_id == user_id,
                        ApplicationModel.next_follow_up_at.is_not(None),
                        ApplicationModel.next_follow_up_at <= now,
                        ApplicationModel.status.not_in(_CLOSED_STATUSES),
                    )
                )
            ).scalar_one()
        )
        upcoming_interviews = int(
            (
                await self.session.execute(
                    select(func.count())
                    .select_from(ApplicationInterviewModel)
                    .join(
                        ApplicationModel,
                        ApplicationInterviewModel.application_id == ApplicationModel.id,
                    )
                    .where(
                        ApplicationModel.user_id == user_id,
                        ApplicationInterviewModel.outcome == InterviewOutcome.PENDING.value,
                        ApplicationInterviewModel.scheduled_at.is_not(None),
                        ApplicationInterviewModel.scheduled_at >= now,
                    )
                )
            ).scalar_one()
        )

        stmt = (
            select(ApplicationModel, CompanyModel.logo_url)
            .outerjoin(CompanyModel, ApplicationModel.company_id == CompanyModel.id)
            .where(ApplicationModel.user_id == user_id)
        )
        if not include_closed:
            stmt = stmt.where(ApplicationModel.status.not_in(_CLOSED_STATUSES))
        else:
            stmt = stmt.where(ApplicationModel.status != ApplicationStatus.ARCHIVED.value)

        raw_rows = (
            await self.session.execute(
                stmt.order_by(ApplicationModel.updated_at.desc()).limit(300)
            )
        ).all()
        items = await self._hydrate_list_rows([(r[0], r[1]) for r in raw_rows])

        return ApplicationBoardData(
            counts_by_status=counts_by_status,
            total_active=total_active,
            total_applied_ever=total_applied_ever,
            overdue_follow_ups=overdue_follow_ups,
            upcoming_interviews=upcoming_interviews,
            items=items,
        )

    async def get_detail(
        self, application_id: UUID, user_id: UUID
    ) -> ApplicationDetailData | None:
        stmt = (
            select(ApplicationModel, CompanyModel.logo_url)
            .outerjoin(CompanyModel, ApplicationModel.company_id == CompanyModel.id)
            .where(
                ApplicationModel.id == application_id,
                ApplicationModel.user_id == user_id,
            )
        )
        row = (await self.session.execute(stmt)).one_or_none()
        if row is None:
            return None

        app_model, logo_url = row
        docs = (
            await self.session.execute(
                select(ApplicationDocumentModel).where(
                    ApplicationDocumentModel.application_id == application_id
                )
            )
        ).scalars().all()
        cv_doc: ApplicationDocument | None = None
        cl_doc: ApplicationDocument | None = None
        for d in docs:
            entity = self._to_document(d)
            if entity.doc_type == DocumentType.CV:
                cv_doc = entity
            elif entity.doc_type == DocumentType.COVER_LETTER:
                cl_doc = entity

        interviews = (
            await self.session.execute(
                select(ApplicationInterviewModel)
                .where(ApplicationInterviewModel.application_id == application_id)
                .order_by(
                    ApplicationInterviewModel.scheduled_at.asc().nulls_last(),
                    ApplicationInterviewModel.created_at.asc(),
                )
            )
        ).scalars().all()

        events = (
            await self.session.execute(
                select(ApplicationEventModel)
                .where(ApplicationEventModel.application_id == application_id)
                .order_by(ApplicationEventModel.created_at.desc())
                .limit(100)
            )
        ).scalars().all()

        return ApplicationDetailData(
            application=self._to_application(app_model),
            company_logo_url=logo_url,
            cv_document=cv_doc,
            cover_letter_document=cl_doc,
            interviews=[self._to_interview(i) for i in interviews],
            events=[self._to_event(e) for e in events],
        )

    async def get_document(
        self, application_id: UUID, doc_type: DocumentType
    ) -> ApplicationDocument | None:
        stmt = select(ApplicationDocumentModel).where(
            ApplicationDocumentModel.application_id == application_id,
            ApplicationDocumentModel.doc_type == doc_type.value,
        )
        model = (await self.session.execute(stmt)).scalar_one_or_none()
        return self._to_document(model) if model is not None else None

    async def upsert_document(self, doc: ApplicationDocument) -> ApplicationDocument:
        existing = await self.get_document(doc.application_id, doc.doc_type)
        next_version = (existing.version + 1) if existing is not None else 1
        stmt = (
            pg_insert(ApplicationDocumentModel)
            .values(
                id=doc.id,
                application_id=doc.application_id,
                doc_type=doc.doc_type.value,
                yaml_content=doc.yaml_content,
                version=next_version,
                last_generated_at=existing.last_generated_at if existing else None,
                created_at=doc.created_at,
                updated_at=doc.updated_at,
            )
            .on_conflict_do_update(
                constraint="uq_application_documents_app_doc_type",
                set_={
                    "yaml_content": doc.yaml_content,
                    "version": next_version,
                    "updated_at": doc.updated_at,
                },
            )
        )
        await self.session.execute(stmt)
        await self.session.flush()
        saved = await self.get_document(doc.application_id, doc.doc_type)
        assert saved is not None
        return saved

    async def mark_document_generated(
        self, application_id: UUID, doc_type: DocumentType, now: datetime
    ) -> None:
        await self.session.execute(
            update(ApplicationDocumentModel)
            .where(
                ApplicationDocumentModel.application_id == application_id,
                ApplicationDocumentModel.doc_type == doc_type.value,
            )
            .values(last_generated_at=now, updated_at=now)
        )

    async def create_interview(
        self, interview: ApplicationInterview
    ) -> ApplicationInterview:
        model = ApplicationInterviewModel(
            id=interview.id,
            application_id=interview.application_id,
            round_name=interview.round_name,
            kind=interview.kind.value,
            scheduled_at=interview.scheduled_at,
            interviewer_name=interview.interviewer_name,
            meeting_url=interview.meeting_url,
            outcome=interview.outcome.value,
            notes=interview.notes,
            created_at=interview.created_at,
            updated_at=interview.updated_at,
        )
        self.session.add(model)
        await self.session.flush()
        return self._to_interview(model)

    async def get_interview(
        self, interview_id: UUID, application_id: UUID
    ) -> ApplicationInterview | None:
        stmt = select(ApplicationInterviewModel).where(
            ApplicationInterviewModel.id == interview_id,
            ApplicationInterviewModel.application_id == application_id,
        )
        model = (await self.session.execute(stmt)).scalar_one_or_none()
        return self._to_interview(model) if model is not None else None

    async def update_interview(
        self, interview: ApplicationInterview
    ) -> ApplicationInterview:
        model = await self.session.get(ApplicationInterviewModel, interview.id)
        if model is None:
            return await self.create_interview(interview)
        model.round_name = interview.round_name
        model.kind = interview.kind.value
        model.scheduled_at = interview.scheduled_at
        model.interviewer_name = interview.interviewer_name
        model.meeting_url = interview.meeting_url
        model.outcome = interview.outcome.value
        model.notes = interview.notes
        model.updated_at = interview.updated_at
        await self.session.flush()
        return self._to_interview(model)

    async def delete_interview(
        self, interview_id: UUID, application_id: UUID
    ) -> bool:
        res = await self.session.execute(
            delete(ApplicationInterviewModel).where(
                ApplicationInterviewModel.id == interview_id,
                ApplicationInterviewModel.application_id == application_id,
            )
        )
        return (res.rowcount or 0) > 0  # type: ignore[attr-defined]

    async def add_event(self, event: ApplicationEvent) -> ApplicationEvent:
        model = ApplicationEventModel(
            id=event.id,
            application_id=event.application_id,
            event_type=event.event_type.value,
            from_status=event.from_status,
            to_status=event.to_status,
            message=event.message,
            created_at=event.created_at,
        )
        self.session.add(model)
        await self.session.flush()
        return self._to_event(model)

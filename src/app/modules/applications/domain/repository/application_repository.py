from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol
from uuid import UUID

from app.modules.applications.domain.entities.application_entity import (
    Application,
    ApplicationDocument,
    ApplicationEvent,
    ApplicationInterview,
    ApplicationSettings,
    ApplicationStatus,
    DocumentType,
)
from app.shared.domain.pagination import Page, PageParams


@dataclass(frozen=True, slots=True)
class ApplicationListFilters:
    status: ApplicationStatus | None = None
    query: str | None = None
    has_follow_up: bool | None = None
    include_archived: bool = False
    sort: str = "updated"  # "updated" | "applied" | "follow_up" | "company"


@dataclass(frozen=True, slots=True)
class ApplicationListRow:
    application: Application
    company_logo_url: str | None
    has_cv_yaml: bool
    has_cover_letter_yaml: bool
    cv_last_generated_at: datetime | None
    cover_letter_last_generated_at: datetime | None
    interview_count: int


@dataclass(frozen=True, slots=True)
class ApplicationDetailData:
    application: Application
    company_logo_url: str | None
    cv_document: ApplicationDocument | None
    cover_letter_document: ApplicationDocument | None
    interviews: list[ApplicationInterview] = field(default_factory=list)
    events: list[ApplicationEvent] = field(default_factory=list)


@dataclass(frozen=True, slots=True)
class ApplicationBoardData:
    counts_by_status: dict[str, int]
    total_active: int
    total_applied_ever: int
    overdue_follow_ups: int
    upcoming_interviews: int
    items: list[ApplicationListRow]


class ApplicationRepository(Protocol):
    async def get_or_create_settings(
        self, user_id: UUID, *, default_candidate_name: str = ""
    ) -> ApplicationSettings: ...

    async def update_settings(self, settings: ApplicationSettings) -> ApplicationSettings: ...

    async def get_by_id(self, application_id: UUID, user_id: UUID) -> Application | None: ...

    async def get_by_job_id(self, user_id: UUID, job_id: UUID) -> Application | None: ...

    async def create(self, application: Application) -> Application: ...

    async def update(self, application: Application) -> Application: ...

    async def delete(self, application_id: UUID, user_id: UUID) -> bool: ...

    async def list_applications(
        self,
        user_id: UUID,
        filters: ApplicationListFilters,
        params: PageParams,
    ) -> Page[ApplicationListRow]: ...

    async def get_board(
        self,
        user_id: UUID,
        *,
        include_closed: bool,
        now: datetime,
    ) -> ApplicationBoardData: ...

    async def get_detail(
        self, application_id: UUID, user_id: UUID
    ) -> ApplicationDetailData | None: ...

    async def get_document(
        self, application_id: UUID, doc_type: DocumentType
    ) -> ApplicationDocument | None: ...

    async def upsert_document(
        self, doc: ApplicationDocument
    ) -> ApplicationDocument: ...

    async def mark_document_generated(
        self, application_id: UUID, doc_type: DocumentType, now: datetime
    ) -> None: ...

    async def create_interview(
        self, interview: ApplicationInterview
    ) -> ApplicationInterview: ...

    async def get_interview(
        self, interview_id: UUID, application_id: UUID
    ) -> ApplicationInterview | None: ...

    async def update_interview(
        self, interview: ApplicationInterview
    ) -> ApplicationInterview: ...

    async def delete_interview(
        self, interview_id: UUID, application_id: UUID
    ) -> bool: ...

    async def add_event(self, event: ApplicationEvent) -> ApplicationEvent: ...

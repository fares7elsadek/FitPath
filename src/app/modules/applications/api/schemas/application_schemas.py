from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.applications.domain.entities.application_entity import (
    DEFAULT_FILENAME_PATTERN,
    ApplicationEventType,
    ApplicationStatus,
    DocumentType,
    InterviewKind,
    InterviewOutcome,
)


class ApplicationSettingsPayload(BaseModel):
    candidate_name: str = Field(max_length=150, default="")
    prompt_template: str = Field(min_length=1, max_length=300000)
    base_cv_yaml: str | None = Field(default=None, max_length=102400)
    filename_pattern: str = Field(
        min_length=1,
        max_length=255,
        default=DEFAULT_FILENAME_PATTERN,
    )


class ApplicationSettingsResponse(ApplicationSettingsPayload):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    supported_placeholders: list[str]
    created_at: datetime
    updated_at: datetime


class TestRenderBaseCvRequest(BaseModel):
    yaml_content: str | None = Field(default=None, max_length=102400)


class CreateManualApplicationRequest(BaseModel):
    company_name: str = Field(min_length=1, max_length=255)
    job_title: str = Field(min_length=1, max_length=500)
    job_url: str | None = Field(default=None, max_length=2048)
    location_summary: str | None = Field(default=None, max_length=255)
    work_mode: str | None = Field(default=None, max_length=20)
    job_description: str = Field(default="", max_length=100000)
    status: ApplicationStatus = ApplicationStatus.PREPARING
    notes: str | None = Field(default=None, max_length=10000)


class UpdateApplicationRequest(BaseModel):
    status: ApplicationStatus | None = None
    status_note: str | None = Field(default=None, max_length=1000)
    company_name: str | None = Field(default=None, min_length=1, max_length=255)
    job_title: str | None = Field(default=None, min_length=1, max_length=500)
    job_url: str | None = Field(default=None, max_length=2048)
    location_summary: str | None = Field(default=None, max_length=255)
    work_mode: str | None = Field(default=None, max_length=20)
    job_description: str | None = Field(default=None, max_length=100000)
    applied_at: datetime | None = None
    next_follow_up_at: datetime | None = None
    recruiter_name: str | None = Field(default=None, max_length=200)
    recruiter_email: str | None = Field(default=None, max_length=255)
    recruiter_url: str | None = Field(default=None, max_length=2048)
    salary_expected: str | None = Field(default=None, max_length=120)
    salary_offered: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=10000)


class ApplicationSummaryResponse(BaseModel):
    id: UUID
    job_id: UUID | None
    company_id: UUID | None
    company_name: str
    company_logo_url: str | None
    job_title: str
    job_url: str | None
    location_summary: str | None
    work_mode: str | None
    status: ApplicationStatus
    applied_at: datetime | None
    next_follow_up_at: datetime | None
    recruiter_name: str | None
    salary_expected: str | None
    salary_offered: str | None
    has_cv_yaml: bool
    has_cover_letter_yaml: bool
    cv_last_generated_at: datetime | None
    cover_letter_last_generated_at: datetime | None
    interview_count: int
    status_changed_at: datetime
    created_at: datetime
    updated_at: datetime


class ApplicationBoardResponse(BaseModel):
    counts_by_status: dict[str, int]
    total_active: int
    total_applied_ever: int
    overdue_follow_ups: int
    upcoming_interviews: int
    items: list[ApplicationSummaryResponse]


class ApplicationDocumentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    application_id: UUID
    doc_type: DocumentType
    yaml_content: str
    version: int
    last_generated_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ApplicationInterviewResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    application_id: UUID
    round_name: str
    kind: InterviewKind
    scheduled_at: datetime | None
    interviewer_name: str | None
    meeting_url: str | None
    outcome: InterviewOutcome
    notes: str | None
    created_at: datetime
    updated_at: datetime


class ApplicationEventResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    application_id: UUID
    event_type: ApplicationEventType
    from_status: str | None
    to_status: str | None
    message: str | None
    created_at: datetime


class ApplicationDetailResponse(BaseModel):
    id: UUID
    job_id: UUID | None
    company_id: UUID | None
    company_name: str
    company_logo_url: str | None
    job_title: str
    job_url: str | None
    location_summary: str | None
    work_mode: str | None
    job_description: str
    status: ApplicationStatus
    applied_at: datetime | None
    next_follow_up_at: datetime | None
    recruiter_name: str | None
    recruiter_email: str | None
    recruiter_url: str | None
    salary_expected: str | None
    salary_offered: str | None
    notes: str | None
    status_changed_at: datetime
    created_at: datetime
    updated_at: datetime
    cv_document: ApplicationDocumentResponse | None
    cover_letter_document: ApplicationDocumentResponse | None
    interviews: list[ApplicationInterviewResponse]
    events: list[ApplicationEventResponse]


class StartFromJobResponse(BaseModel):
    application_id: UUID
    status: ApplicationStatus
    created: bool


class RenderedPromptResponse(BaseModel):
    application_id: UUID
    rendered_prompt: str
    placeholders: list[str]


class SaveDocumentYamlRequest(BaseModel):
    yaml_content: str = Field(min_length=1, max_length=102400)


class GeneratePdfRequest(BaseModel):
    yaml_content: str | None = Field(default=None, max_length=102400)
    save_yaml: bool = True


class CreateInterviewRequest(BaseModel):
    round_name: str = Field(min_length=1, max_length=150)
    kind: InterviewKind = InterviewKind.TECHNICAL
    scheduled_at: datetime | None = None
    interviewer_name: str | None = Field(default=None, max_length=200)
    meeting_url: str | None = Field(default=None, max_length=2048)
    outcome: InterviewOutcome = InterviewOutcome.PENDING
    notes: str | None = Field(default=None, max_length=5000)


class UpdateInterviewRequest(BaseModel):
    round_name: str | None = Field(default=None, min_length=1, max_length=150)
    kind: InterviewKind | None = None
    scheduled_at: datetime | None = None
    interviewer_name: str | None = Field(default=None, max_length=200)
    meeting_url: str | None = Field(default=None, max_length=2048)
    outcome: InterviewOutcome | None = None
    notes: str | None = Field(default=None, max_length=5000)


class AddNoteRequest(BaseModel):
    message: str = Field(min_length=1, max_length=5000)


class ExtractJobUrlRequest(BaseModel):
    url: str = Field(min_length=1, max_length=2048)


class ExtractJobUrlResponse(BaseModel):
    fetched: bool
    partial: bool
    source_method: str
    job_url: str
    company_name: str | None = None
    job_title: str | None = None
    location_summary: str | None = None
    work_mode: str | None = None
    job_description: str = ""
    warning: str | None = None

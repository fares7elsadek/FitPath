from dataclasses import dataclass, field
from datetime import UTC, datetime
from enum import StrEnum
from uuid import UUID, uuid4


class ApplicationStatus(StrEnum):
    PREPARING = "preparing"
    APPLIED = "applied"
    SCREENING = "screening"
    ASSESSMENT = "assessment"
    INTERVIEW = "interview"
    FINAL_INTERVIEW = "final_interview"
    OFFER = "offer"
    HIRED = "hired"
    REJECTED = "rejected"
    WITHDRAWN = "withdrawn"
    GHOSTED = "ghosted"
    ARCHIVED = "archived"


class DocumentType(StrEnum):
    CV = "cv"
    COVER_LETTER = "cover_letter"


class InterviewKind(StrEnum):
    SCREENING = "screening"
    ASSESSMENT = "assessment"
    TECHNICAL = "technical"
    HR = "hr"
    FINAL = "final"
    OTHER = "other"


class InterviewOutcome(StrEnum):
    PENDING = "pending"
    PASSED = "passed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class ApplicationEventType(StrEnum):
    CREATED = "created"
    STATUS_CHANGED = "status_changed"
    YAML_SAVED = "yaml_saved"
    PDF_GENERATED = "pdf_generated"
    INTERVIEW_ADDED = "interview_added"
    INTERVIEW_UPDATED = "interview_updated"
    NOTE_ADDED = "note_added"


DEFAULT_FILENAME_PATTERN = "{candidate_name}_{job_title}_{company_name}_{doc_type}"

DEFAULT_PROMPT_TEMPLATE = """You are helping me tailor my CV and Cover Letter for the following job opportunity.

IMPORTANT RULES:
- Never fabricate or invent experience, skills, dates, companies, projects, or qualifications.
- Only reorganize, prioritize, and refine wording from my real background to align with the job description.
- Output TWO separate YAML code blocks:
  1. A valid RenderCV v2 YAML block starting with `cv:` for my tailored CV.
  2. A Cover Letter YAML block starting with `cover_letter:` (with fields: `sender_name`, `sender_email`, `sender_phone`, `sender_location`, `sender_links`, `date`, `recipient_name`, `company_name`, `role_title`, `subject`, `salutation`, `paragraphs`, `closing`, `signature`).

TARGET JOB:
- Role: [job_title]
- Company: [company_name]
- Location: [location] ([work_mode])

JOB DESCRIPTION:
[job_description]

MY BASE CV YAML:
[base_cv_yaml]
"""


@dataclass
class ApplicationSettings:
    user_id: UUID
    id: UUID = field(default_factory=uuid4)
    candidate_name: str = ""
    prompt_template: str = DEFAULT_PROMPT_TEMPLATE
    base_cv_yaml: str | None = None
    filename_pattern: str = DEFAULT_FILENAME_PATTERN
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))


@dataclass
class Application:
    user_id: UUID
    company_name: str
    job_title: str
    id: UUID = field(default_factory=uuid4)
    job_id: UUID | None = None
    company_id: UUID | None = None
    job_url: str | None = None
    location_summary: str | None = None
    work_mode: str | None = None
    job_description: str = ""
    status: ApplicationStatus = ApplicationStatus.PREPARING
    applied_at: datetime | None = None
    next_follow_up_at: datetime | None = None
    recruiter_name: str | None = None
    recruiter_email: str | None = None
    recruiter_url: str | None = None
    salary_expected: str | None = None
    salary_offered: str | None = None
    notes: str | None = None
    status_changed_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))


@dataclass
class ApplicationDocument:
    application_id: UUID
    doc_type: DocumentType
    yaml_content: str
    id: UUID = field(default_factory=uuid4)
    version: int = 1
    last_generated_at: datetime | None = None
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))


@dataclass
class ApplicationInterview:
    application_id: UUID
    round_name: str
    id: UUID = field(default_factory=uuid4)
    kind: InterviewKind = InterviewKind.TECHNICAL
    scheduled_at: datetime | None = None
    interviewer_name: str | None = None
    meeting_url: str | None = None
    outcome: InterviewOutcome = InterviewOutcome.PENDING
    notes: str | None = None
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))


@dataclass
class ApplicationEvent:
    application_id: UUID
    event_type: ApplicationEventType
    id: UUID = field(default_factory=uuid4)
    from_status: str | None = None
    to_status: str | None = None
    message: str | None = None
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))

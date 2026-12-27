from dataclasses import dataclass, field
from datetime import UTC, datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any
from uuid import UUID, uuid4


class JobStatus(StrEnum):
    OPEN = "open"
    CLOSED = "closed"


class FilterDecision(StrEnum):
    PENDING = "pending"
    APPROVED_BY_FITPATHY = "approved_by_fitpathy"
    RELEVANT = "relevant"
    NEEDS_REVIEW = "needs_review"
    REJECTED = "rejected"


@dataclass
class JobPosting:
    source_id: UUID
    external_id: str
    title: str
    title_normalized: str
    posting_url: str
    apply_url: str
    url_normalized: str
    content_hash: str
    id: UUID = field(default_factory=uuid4)
    canonical_job_id: UUID | None = None
    company_id: UUID | None = None
    seniority: str | None = None
    locations_raw: list[dict[str, Any]] = field(default_factory=list)
    locations_parsed: list[dict[str, Any]] = field(default_factory=list)
    work_mode: str | None = None
    work_mode_source: str = "inferred"
    employment_type: str | None = None
    department: str | None = None
    requisition_id: str | None = None
    description_html: str | None = None
    description_text: str = ""
    salary_min: Decimal | None = None
    salary_max: Decimal | None = None
    salary_currency: str | None = None
    salary_interval: str | None = None
    published_at: datetime | None = None
    status: JobStatus = JobStatus.OPEN
    first_seen_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    last_seen_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    content_changed_at: datetime | None = None
    closed_at: datetime | None = None
    missed_scans: int = 0
    raw_payload: dict[str, Any] = field(default_factory=dict)
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))


@dataclass
class Job:
    title: str
    title_normalized: str
    id: UUID = field(default_factory=uuid4)
    company_id: UUID | None = None
    primary_posting_id: UUID | None = None
    seniority: str | None = None
    location_keys: list[str] = field(default_factory=list)
    countries: list[str] = field(default_factory=list)
    work_mode: str | None = None
    employment_type: str | None = None
    status: JobStatus = JobStatus.OPEN
    posting_count: int = 1
    is_repost: bool = False
    first_seen_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    last_seen_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    closed_at: datetime | None = None
    filter_decision: FilterDecision = FilterDecision.PENDING
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = field(default_factory=lambda: datetime.now(UTC))

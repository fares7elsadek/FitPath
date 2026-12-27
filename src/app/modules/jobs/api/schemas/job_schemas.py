from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field

from app.modules.filtering.api.schemas.filter_schemas import (
    JobAIEvaluationResponse,
    RejectionRuleCount,
    RuleResultResponse,
)
from app.modules.jobs.domain.entities.job_entity import FilterDecision, JobStatus


class JobSummaryResponse(BaseModel):
    id: UUID
    company_id: UUID | None
    company_name: str | None
    company_logo_url: str | None
    title: str
    seniority: str | None
    work_mode: str | None
    employment_type: str | None
    location_keys: list[str]
    countries: list[str]
    locations_raw: list[dict[str, Any]]
    status: JobStatus
    posting_count: int
    is_repost: bool
    filter_decision: FilterDecision
    has_override: bool
    override_decision: FilterDecision | None
    override_note: str | None
    ai_evaluation: JobAIEvaluationResponse | None = None
    application_id: UUID | None = None
    application_status: str | None = None
    apply_url: str | None
    posting_url: str | None
    salary_min: Decimal | None
    salary_max: Decimal | None
    salary_currency: str | None
    salary_interval: str | None
    rule_results: list[RuleResultResponse]
    extracted_facts: dict[str, Any]
    first_seen_at: datetime
    last_seen_at: datetime


class LinkedPostingResponse(BaseModel):
    id: UUID
    source_id: UUID
    source_display_name: str | None
    source_provider_kind: str | None
    external_id: str
    title: str
    status: JobStatus
    posting_url: str
    apply_url: str
    requisition_id: str | None
    department: str | None
    locations_raw: list[dict[str, Any]]
    first_seen_at: datetime
    last_seen_at: datetime
    closed_at: datetime | None


class JobDetailResponse(BaseModel):
    id: UUID
    company_id: UUID | None
    company_name: str | None
    company_logo_url: str | None
    company_website_domain: str | None
    primary_posting_id: UUID | None
    title: str
    title_normalized: str
    seniority: str | None
    work_mode: str | None
    employment_type: str | None
    department: str | None
    location_keys: list[str]
    countries: list[str]
    locations_raw: list[dict[str, Any]]
    status: JobStatus
    posting_count: int
    is_repost: bool
    filter_decision: FilterDecision
    evaluation_decision: FilterDecision | None
    override_decision: FilterDecision | None
    override_note: str | None
    ai_evaluation: JobAIEvaluationResponse | None = None
    application_id: UUID | None = None
    application_status: str | None = None
    description_html: str | None
    description_text: str
    apply_url: str | None
    posting_url: str | None
    salary_min: Decimal | None
    salary_max: Decimal | None
    salary_currency: str | None
    salary_interval: str | None
    published_at: datetime | None
    first_seen_at: datetime
    last_seen_at: datetime
    closed_at: datetime | None
    evaluated_at: datetime | None
    profile_version: int | None
    rules_version: int | None
    rule_results: list[RuleResultResponse]
    extracted_facts: dict[str, Any]
    postings: list[LinkedPostingResponse]


class JobStatsResponse(BaseModel):
    total_open: int
    total_closed: int
    by_decision: dict[str, int]
    top_rejection_rules: list[RejectionRuleCount]
    new_today: int
    new_last_7_days: int


class SetOverrideRequest(BaseModel):
    decision: FilterDecision
    note: str | None = Field(default=None, max_length=1000)


class OverrideResponse(BaseModel):
    job_id: UUID
    decision: FilterDecision
    note: str | None
    updated_at: datetime


class BulkSetOverrideRequest(BaseModel):
    job_ids: list[UUID] = Field(min_length=1, max_length=100)
    decision: FilterDecision
    note: str | None = Field(default=None, max_length=1000)


class BulkOverrideResponse(BaseModel):
    updated_count: int
    decision: FilterDecision


class DeleteRejectedJobsResponse(BaseModel):
    deleted_jobs: int
    deleted_postings: int


class UnmergeResponse(BaseModel):
    original_job_id: UUID
    new_job_id: UUID
    posting_id: UUID

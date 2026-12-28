from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.filtering.domain.entities.filter_entity import UnknownVisaPolicy
from app.modules.filtering.domain.enums.AIProvider import AIProvider
from app.modules.jobs.domain.entities.job_entity import FilterDecision


class FilterProfilePayload(BaseModel):
    home_country_code: str = Field(min_length=2, max_length=2, default="EG")
    target_role_families: list[str] = Field(default_factory=list)
    include_title_keywords: list[str] = Field(default_factory=list)
    exclude_title_keywords: list[str] = Field(default_factory=list)
    excluded_seniority: list[str] = Field(default_factory=list)
    years_of_experience: int = Field(ge=0, le=50, default=1)
    experience_tolerance_years: int = Field(ge=0, le=10, default=1)
    known_skills: list[str] = Field(default_factory=list)
    known_languages: list[str] = Field(default_factory=list)
    accepted_work_modes: list[str] = Field(default_factory=list)
    relocation_regions: list[str] = Field(default_factory=list)
    excluded_employment_types: list[str] = Field(default_factory=list)
    unknown_visa_policy: UnknownVisaPolicy = UnknownVisaPolicy.NEEDS_REVIEW
    respect_remote_scope: bool = True
    candidate_summary: str | None = Field(default=None, max_length=12000)


class FilterProfileResponse(FilterProfilePayload):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    version: int
    created_at: datetime
    updated_at: datetime


class OptionItem(BaseModel):
    id: str
    label: str


class SkillOptionItem(BaseModel):
    id: str
    label: str
    category: str
    implies: list[str]


class CountryOptionItem(BaseModel):
    code: str
    name: str


class RegionOptionItem(BaseModel):
    code: str
    label: str


class FilterOptionsResponse(BaseModel):
    role_families: list[OptionItem]
    skills: list[SkillOptionItem]
    spoken_languages: list[OptionItem]
    countries: list[CountryOptionItem]
    relocation_regions: list[RegionOptionItem]
    seniority_levels: list[OptionItem]
    work_modes: list[OptionItem]
    employment_types: list[OptionItem]
    unknown_visa_policies: list[OptionItem]


class RejectionRuleCount(BaseModel):
    rule: str
    count: int


class PreviewSampleJobResponse(BaseModel):
    id: UUID
    title: str
    company_name: str | None
    decision: FilterDecision
    rejection_reasons: list[str]
    work_mode: str | None
    countries: list[str]


class FilterPreviewResponse(BaseModel):
    evaluated_count: int
    counts: dict[str, int]
    top_rejection_rules: list[RejectionRuleCount]
    samples: dict[str, list[PreviewSampleJobResponse]]


class ReevaluateResponse(BaseModel):
    enqueued: bool
    message: str


class AIStatusResponse(BaseModel):
    enabled: bool
    agent_name: str
    model_id: str | None = None
    batch_size: int
    pending_jobs: int
    batches_used_today: int
    daily_batch_limit: int
    enabled_models_count: int = 0
    available_models_count: int = 0
    is_running: bool = False
    last_batch_status: str | None = None
    last_batch_error: str | None = None
    last_batch_at: datetime | None = None


class AIModelCreateRequest(BaseModel):
    agent_name: str = Field(default="Fitpathy", min_length=1, max_length=40)
    provider: AIProvider = AIProvider.GEMINI
    model_id: str = Field(min_length=1, max_length=100)
    priority: int = Field(default=1, ge=1, le=1000)
    enabled: bool = True
    api_key: str = Field(min_length=1, max_length=512)
    jobs_batch_size: int = Field(default=10, ge=1, le=50)
    input_tokens_per_job: int = Field(default=700, ge=100, le=8000)
    output_tokens_per_job: int = Field(default=180, ge=50, le=2000)
    max_input_tokens: int = Field(default=16000, ge=1024, le=1000000)
    max_output_tokens: int = Field(default=4096, ge=256, le=65536)
    temperature: float = Field(default=0.1, ge=0.0, le=2.0)
    approval_min_match_pct: int = Field(default=60, ge=0, le=100)
    max_batches_per_run: int = Field(default=5, ge=1, le=100)
    min_seconds_between_requests: int = Field(default=20, ge=0, le=300)
    max_requests_per_day: int = Field(default=400, ge=1, le=100000)


class AIModelUpdateRequest(BaseModel):
    agent_name: str | None = Field(default=None, min_length=1, max_length=40)
    provider: AIProvider | None = None
    model_id: str | None = Field(default=None, min_length=1, max_length=100)
    priority: int | None = Field(default=None, ge=1, le=1000)
    enabled: bool | None = None
    api_key: str | None = Field(default=None, min_length=1, max_length=512)
    jobs_batch_size: int | None = Field(default=None, ge=1, le=50)
    input_tokens_per_job: int | None = Field(default=None, ge=100, le=8000)
    output_tokens_per_job: int | None = Field(default=None, ge=50, le=2000)
    max_input_tokens: int | None = Field(default=None, ge=1024, le=1000000)
    max_output_tokens: int | None = Field(default=None, ge=256, le=65536)
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)
    approval_min_match_pct: int | None = Field(default=None, ge=0, le=100)
    max_batches_per_run: int | None = Field(default=None, ge=1, le=100)
    min_seconds_between_requests: int | None = Field(default=None, ge=0, le=300)
    max_requests_per_day: int | None = Field(default=None, ge=1, le=100000)


class AIModelResponse(BaseModel):
    id: UUID
    user_id: UUID
    agent_name: str
    provider: AIProvider
    model_id: str
    priority: int
    enabled: bool
    api_key_preview: str
    jobs_batch_size: int
    input_tokens_per_job: int
    output_tokens_per_job: int
    max_input_tokens: int
    max_output_tokens: int
    temperature: float
    approval_min_match_pct: int
    max_batches_per_run: int
    min_seconds_between_requests: int
    max_requests_per_day: int
    batches_used_today: int
    remaining_requests_today: int
    has_capacity: bool
    created_at: datetime
    updated_at: datetime


class AIModelListResponse(BaseModel):
    items: list[AIModelResponse]


class JobAIEvaluationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    agent_name: str
    model_id: str
    prompt_version: int
    stage1_decision: FilterDecision
    decision: FilterDecision
    match_percentage: int
    reason: str
    strengths: list[str]
    concerns: list[str]
    evaluated_at: datetime


class RuleResultResponse(BaseModel):
    rule: str
    outcome: str
    message: str
    evidence: str | None = None


class ExtractedFactsResponse(BaseModel):
    model_config = ConfigDict(extra="allow")

    min_years: int | None = None
    max_years: int | None = None
    skills_in_title: list[str] = Field(default_factory=list)
    skills_required_languages: list[str] = Field(default_factory=list)
    skills_required_frameworks: list[str] = Field(default_factory=list)
    skills_required_other: list[str] = Field(default_factory=list)
    skills_nice_to_have: list[str] = Field(default_factory=list)
    visa_positive: list[str] = Field(default_factory=list)
    relocation_positive: list[str] = Field(default_factory=list)
    visa_relocation_negative: list[str] = Field(default_factory=list)
    spoken_languages_required: list[str] = Field(default_factory=list)
    spoken_languages_preferred: list[str] = Field(default_factory=list)
    countries: list[str] = Field(default_factory=list)
    remote_scopes: list[str] = Field(default_factory=list)
    extra: dict[str, Any] = Field(default_factory=dict)

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.sources.domain.entities.source_entity import ProviderKind, ScanStatus


class DetectSourceRequest(BaseModel):
    url: str = Field(min_length=4, max_length=2048)


class DetectedSourceResponse(BaseModel):
    provider_kind: ProviderKind
    provider_key: str
    config: dict[str, Any]
    suggested_name: str
    confidence: str


class CreateSourceRequest(BaseModel):
    provider_kind: ProviderKind | None = None
    config: dict[str, Any] | None = None
    careers_url: str | None = Field(default=None, max_length=2048)
    display_name: str | None = Field(default=None, min_length=1, max_length=200)
    company_id: UUID | None = None
    enabled: bool = True
    scan_interval_minutes: int | None = Field(default=None, ge=15, le=10080)


class UpdateSourceRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=200)
    careers_url: str | None = Field(default=None, max_length=2048)
    config: dict[str, Any] | None = None
    company_id: UUID | None = None
    enabled: bool | None = None
    scan_interval_minutes: int | None = Field(default=None, ge=15, le=10080)


class JobSourceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    company_id: UUID | None
    provider_kind: ProviderKind
    provider_key: str
    display_name: str
    careers_url: str | None
    config: dict[str, Any]
    enabled: bool
    scan_interval_minutes: int
    next_scan_at: datetime | None
    last_scan_started_at: datetime | None
    last_success_at: datetime | None
    last_error_at: datetime | None
    last_error: str | None
    consecutive_failures: int
    last_posting_count: int | None
    created_at: datetime
    updated_at: datetime


class ScanRunResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    source_id: UUID
    started_at: datetime
    finished_at: datetime | None
    status: ScanStatus
    is_complete: bool
    postings_seen: int
    postings_new: int
    postings_updated: int
    postings_closed: int
    http_requests: int
    error_type: str | None
    error_detail: str | None


class TriggerScanResponse(BaseModel):
    source_id: UUID
    enqueued: bool
    message: str


class BulkCreateSourcesRequest(BaseModel):
    urls: list[str] = Field(min_length=1, max_length=100)
    scan_interval_minutes: int | None = Field(default=None, ge=15, le=10080)
    enabled: bool = True
    enqueue_initial_scan: bool = True

    @field_validator("urls")
    @classmethod
    def _clean_urls(cls, values: list[str]) -> list[str]:
        cleaned = [u.strip() for u in values if u and u.strip()]
        if not cleaned:
            raise ValueError("Provide at least one non-empty careers URL.")
        if len(cleaned) > 100:
            raise ValueError("At most 100 URLs can be imported in a single request.")
        for item in cleaned:
            if len(item) > 2048:
                raise ValueError("Each URL must be at most 2048 characters.")
        return cleaned


class BulkCreateSourceItemResult(BaseModel):
    url: str
    status: Literal["created", "duplicate", "failed"]
    provider_kind: ProviderKind | None = None
    provider_key: str | None = None
    display_name: str | None = None
    source_id: UUID | None = None
    scan_enqueued: bool = False
    error: str | None = None


class BulkCreateSourcesResponse(BaseModel):
    total: int
    created: int
    duplicates: int
    failed: int
    scans_enqueued: int
    results: list[BulkCreateSourceItemResult]


class BulkUpdateScheduleRequest(BaseModel):
    scan_interval_minutes: int = Field(ge=15, le=10080)
    only_enabled: bool = False


class BulkUpdateScheduleResponse(BaseModel):
    updated_count: int
    scan_interval_minutes: int


class ProviderConfigFieldResponse(BaseModel):
    name: str
    label: str
    required: bool = True
    placeholder: str = ""
    help_text: str = ""
    field_type: Literal["text", "url", "integer", "boolean"] = "text"


class SupportedProviderResponse(BaseModel):
    provider_kind: ProviderKind
    display_name: str
    implementation: Literal["native", "ats_scrapers"]
    category: Literal["ats", "company_site", "gov_board", "job_board"] = "ats"
    tier: int
    input_mode: Literal["slug", "url", "slug_or_url", "none"]
    config_fields: list[ProviderConfigFieldResponse] = Field(default_factory=list)


class SupportedProvidersResponse(BaseModel):
    items: list[SupportedProviderResponse]

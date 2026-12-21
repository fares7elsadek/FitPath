from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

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

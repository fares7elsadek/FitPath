from datetime import UTC, datetime
from enum import StrEnum
from typing import Any
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field


class ProviderKind(StrEnum):
    GREENHOUSE = "greenhouse"
    LEVER = "lever"
    ASHBY = "ashby"
    WORKABLE = "workable"
    RECRUITEE = "recruitee"
    TEAMTAILOR = "teamtailor"
    SMARTRECRUITERS = "smartrecruiters"
    PERSONIO = "personio"
    MANUAL = "manual"


class ScanStatus(StrEnum):
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    ANOMALOUS = "anomalous"


class JobSource(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True, extra="forbid")

    id: UUID = Field(default_factory=uuid4)
    company_id: UUID | None = None
    provider_kind: ProviderKind
    provider_key: str = Field(min_length=1, max_length=255)
    display_name: str = Field(min_length=1, max_length=200)
    careers_url: str | None = None
    config: dict[str, Any] = Field(default_factory=dict)
    enabled: bool = True
    scan_interval_minutes: int = Field(default=360, ge=15)
    next_scan_at: datetime | None = None
    last_scan_started_at: datetime | None = None
    last_success_at: datetime | None = None
    last_error_at: datetime | None = None
    last_error: str | None = None
    consecutive_failures: int = 0
    last_posting_count: int | None = None
    provider_state: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class ScanRun(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID = Field(default_factory=uuid4)
    source_id: UUID
    started_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    finished_at: datetime | None = None
    status: ScanStatus = ScanStatus.RUNNING
    is_complete: bool = False
    postings_seen: int = 0
    postings_new: int = 0
    postings_updated: int = 0
    postings_closed: int = 0
    http_requests: int = 0
    error_type: str | None = None
    error_detail: str | None = None

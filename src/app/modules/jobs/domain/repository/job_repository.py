from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any, Protocol
from uuid import UUID

from app.modules.filtering.domain.entities.filter_entity import JobAIEvaluation
from app.modules.jobs.domain.entities.job_entity import (
    FilterDecision,
    Job,
    JobPosting,
    JobStatus,
)
from app.modules.jobs.domain.services.dedupe import DedupeCandidate
from app.shared.domain.pagination import Page, PageParams


@dataclass(frozen=True, slots=True)
class JobListFilters:
    decision: FilterDecision | None = None
    status: JobStatus | None = JobStatus.OPEN
    company_id: UUID | None = None
    source_id: UUID | None = None
    work_mode: str | None = None
    country: str | None = None
    query: str | None = None
    rejected_by: str | None = None
    first_seen_after: datetime | None = None
    exclude_applied: bool | None = None
    sort: str = "newest"  # "newest" | "match" | "company" | "title"


@dataclass(frozen=True, slots=True)
class JobListRow:
    job: Job
    company_name: str | None
    company_logo_url: str | None
    apply_url: str | None
    posting_url: str | None
    locations_raw: list[dict[str, Any]]
    salary_min: Decimal | None
    salary_max: Decimal | None
    salary_currency: str | None
    salary_interval: str | None
    rule_results: list[dict[str, Any]]
    extracted_facts: dict[str, Any]
    has_override: bool
    override_decision: FilterDecision | None
    override_note: str | None
    ai_evaluation: JobAIEvaluation | None = None
    application_id: UUID | None = None
    application_status: str | None = None


@dataclass(frozen=True, slots=True)
class LinkedPostingRow:
    posting: JobPosting
    source_display_name: str | None
    source_provider_kind: str | None


@dataclass(frozen=True, slots=True)
class JobDetailRow:
    job: Job
    company_name: str | None
    company_logo_url: str | None
    company_website_domain: str | None
    primary_posting: JobPosting | None
    postings: list[LinkedPostingRow]
    evaluation_decision: FilterDecision | None
    rule_results: list[dict[str, Any]]
    extracted_facts: dict[str, Any]
    evaluated_at: datetime | None
    profile_version: int | None
    rules_version: int | None
    override_decision: FilterDecision | None
    override_note: str | None
    ai_evaluation: JobAIEvaluation | None = None
    application_id: UUID | None = None
    application_status: str | None = None


@dataclass(frozen=True, slots=True)
class JobStatsData:
    total_open: int
    total_closed: int
    by_decision: dict[str, int]
    top_rejection_rules: list[dict[str, Any]]
    new_today: int
    new_last_7_days: int


@dataclass(frozen=True, slots=True)
class JobEvaluationInput:
    """Data needed by the filtering engine to evaluate a single canonical job."""

    job: Job
    primary_posting: JobPosting
    company_name: str | None = None
    linked_location_keys: list[str] = field(default_factory=list)


class JobRepository(Protocol):
    async def acquire_company_lock(self, company_id: UUID) -> None: ...

    async def get_postings_by_source(
        self, source_id: UUID, external_ids: list[str]
    ) -> dict[str, JobPosting]: ...

    async def get_purged_external_ids(
        self, source_id: UUID, external_ids: list[str]
    ) -> set[str]:
        """Return the subset of ``external_ids`` previously purged for ``source_id``."""
        ...

    async def prune_purged_postings(
        self, source_id: UUID, seen_external_ids: set[str]
    ) -> int:
        """Delete tombstones for ``source_id`` that are no longer present on the board."""
        ...

    async def create_posting(self, posting: JobPosting) -> JobPosting: ...

    async def update_posting(self, posting: JobPosting) -> JobPosting: ...

    async def touch_postings_last_seen(
        self, posting_ids: list[UUID], now: datetime
    ) -> None: ...

    async def handle_missing_postings(
        self,
        source_id: UUID,
        seen_external_ids: set[str],
        *,
        closure_missed_scans: int,
        now: datetime,
    ) -> tuple[int, list[UUID]]:
        """Increment missed_scans on absent open postings and close those at threshold.

        Returns ``(closed_count, affected_canonical_job_ids)``.
        """
        ...

    async def load_dedupe_candidates(
        self,
        *,
        company_id: UUID | None,
        source_id: UUID,
        url_normalized: str,
        requisition_id: str | None,
        title_normalized: str,
        seniority: str | None = None,
        employment_type: str | None = None,
        fuzzy_title_threshold: float = 92.0,
        filter_by_seniority: bool = False,
    ) -> list[DedupeCandidate]: ...

    async def get_blocked_job_ids(self, posting_id: UUID) -> set[UUID]: ...

    async def create_job(self, job: Job) -> Job: ...

    async def get_job_by_id(self, job_id: UUID) -> Job | None: ...

    async def get_posting_by_id(self, posting_id: UUID) -> JobPosting | None: ...

    async def link_posting_to_job(self, posting_id: UUID, job_id: UUID) -> None: ...

    async def mark_job_repost(self, job_id: UUID) -> None: ...

    async def sync_canonical_job(self, job_id: UUID, now: datetime) -> Job | None: ...

    async def update_job_filter_decision(
        self, job_id: UUID, decision: FilterDecision
    ) -> None: ...

    async def list_jobs(
        self,
        filters: JobListFilters,
        params: PageParams,
    ) -> Page[JobListRow]: ...

    async def get_job_detail(self, job_id: UUID) -> JobDetailRow | None: ...

    async def get_stats(self, now: datetime) -> JobStatsData: ...

    async def get_evaluation_inputs(
        self, job_ids: list[UUID]
    ) -> list[JobEvaluationInput]: ...

    async def list_open_job_ids(
        self, *, limit: int = 200, offset: int = 0
    ) -> list[UUID]: ...

    async def list_stale_open_job_ids(
        self,
        *,
        user_id: UUID,
        profile_version: int,
        rules_version: int,
        limit: int = 200,
    ) -> list[UUID]: ...

    async def list_ai_pending_open_job_ids(
        self,
        *,
        user_id: UUID,
        profile_version: int,
        prompt_version: int,
        limit: int = 50,
    ) -> list[UUID]: ...

    async def count_ai_pending_open_jobs(
        self,
        *,
        user_id: UUID,
        profile_version: int,
        prompt_version: int,
    ) -> int: ...

    async def unmerge_posting(
        self, job_id: UUID, posting_id: UUID, now: datetime
    ) -> Job | None: ...

    async def delete_rejected_jobs(
        self, *, status: JobStatus | None = None, now: datetime | None = None
    ) -> tuple[int, int]:
        """Permanently delete rejected canonical jobs and their linked postings.

        Records lightweight tombstones for deleted open postings so future scans
        skip them instead of re-importing them. Jobs linked to a tracked
        application are preserved.
        Returns ``(deleted_jobs, deleted_postings)``.
        """
        ...

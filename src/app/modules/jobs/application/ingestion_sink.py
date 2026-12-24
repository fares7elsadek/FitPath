from datetime import datetime
import logging
from uuid import UUID

from app.config import Settings
from app.modules.jobs.domain.entities.job_entity import (
    FilterDecision,
    Job,
    JobPosting,
    JobStatus,
)
from app.modules.jobs.domain.repository.job_repository import JobRepository
from app.modules.jobs.domain.services.content_hash import compute_content_hash
from app.modules.jobs.domain.services.dedupe import find_duplicate_match
from app.modules.jobs.domain.services.normalization.location import (
    extract_location_keys,
    parse_locations,
)
from app.modules.jobs.domain.services.normalization.title import normalize_title
from app.modules.jobs.domain.services.normalization.url import normalize_posting_url
from app.modules.jobs.domain.services.normalization.work_mode import infer_work_mode
from app.modules.sources.domain.entities.posting_dto import (
    NormalizedPosting,
    RawPosting,
)
from app.modules.sources.domain.entities.source_entity import JobSource
from app.modules.sources.domain.services.sink import IngestionSummary
from app.shared.domain.clock import Clock, SystemClock

logger = logging.getLogger(__name__)


class JobIngestionSink:
    """Persists normalized postings, runs layered deduplication, and tracks lifecycle.

    Implements ``PostingIngestionSink`` from ``sources`` so ``ScanSourceUseCase``
    remains decoupled from ``jobs`` and ``filtering``.
    """

    def __init__(
        self,
        *,
        job_repo: JobRepository,
        settings: Settings,
        clock: Clock | None = None,
    ) -> None:
        self.job_repo = job_repo
        self.settings = settings
        self.clock: Clock = clock or SystemClock()
        self.last_changed_job_ids: list[UUID] = []

    async def ingest(
        self,
        source: JobSource,
        postings: list[tuple[RawPosting, NormalizedPosting]],
        *,
        is_complete: bool,
    ) -> IngestionSummary:
        now = self.clock.now()
        self.last_changed_job_ids = []

        if source.company_id is not None:
            await self.job_repo.acquire_company_lock(source.company_id)

        # Deduplicate duplicate external_ids within a single provider response defensively
        deduped_input: dict[str, tuple[RawPosting, NormalizedPosting]] = {}
        for raw, norm in postings:
            deduped_input[norm.external_id] = (raw, norm)

        external_ids = list(deduped_input.keys())
        seen_external_ids = set(external_ids)
        purged_external_ids = await self.job_repo.get_purged_external_ids(
            source.id, external_ids
        )
        active_items = (
            {
                ext_id: item
                for ext_id, item in deduped_input.items()
                if ext_id not in purged_external_ids
            }
            if purged_external_ids
            else deduped_input
        )
        existing_map = await self.job_repo.get_postings_by_source(
            source.id, list(active_items.keys())
        )

        new_count = 0
        updated_count = 0
        unchanged_ids: list[UUID] = []
        changed_job_ids: set[UUID] = set()
        jobs_to_sync: set[UUID] = set()

        for ext_id, (raw, norm) in active_items.items():
            posting = self._build_posting(source, raw, norm, now)
            existing = existing_map.get(ext_id)

            if existing is None:
                # NEW posting
                created_posting = await self.job_repo.create_posting(posting)
                job_id = await self._link_or_create_canonical_job(created_posting, source, now)
                jobs_to_sync.add(job_id)
                changed_job_ids.add(job_id)
                new_count += 1
            else:
                was_closed = existing.status == JobStatus.CLOSED
                content_changed = existing.content_hash != posting.content_hash

                if not content_changed and not was_closed:
                    unchanged_ids.append(existing.id)
                    if existing.canonical_job_id is None:
                        posting.id = existing.id
                        posting.first_seen_at = existing.first_seen_at
                        job_id = await self._link_or_create_canonical_job(posting, source, now)
                        jobs_to_sync.add(job_id)
                        changed_job_ids.add(job_id)
                else:
                    posting.id = existing.id
                    posting.canonical_job_id = existing.canonical_job_id
                    posting.first_seen_at = existing.first_seen_at
                    posting.created_at = existing.created_at
                    posting.content_changed_at = (
                        now if content_changed else existing.content_changed_at
                    )
                    posting.status = JobStatus.OPEN
                    posting.closed_at = None
                    posting.missed_scans = 0
                    updated_posting = await self.job_repo.update_posting(posting)

                    if updated_posting.canonical_job_id is None:
                        job_id = await self._link_or_create_canonical_job(
                            updated_posting, source, now
                        )
                    else:
                        job_id = updated_posting.canonical_job_id

                    jobs_to_sync.add(job_id)
                    changed_job_ids.add(job_id)
                    updated_count += 1

        if unchanged_ids:
            await self.job_repo.touch_postings_last_seen(unchanged_ids, now)

        closed_count = 0
        pruned_tombstones = 0
        if is_complete:
            closed_count, affected_jobs = await self.job_repo.handle_missing_postings(
                source.id,
                seen_external_ids,
                closure_missed_scans=self.settings.job_closure_missed_scans,
                now=now,
            )
            jobs_to_sync.update(affected_jobs)
            pruned_tombstones = await self.job_repo.prune_purged_postings(
                source.id, seen_external_ids
            )

        for job_id in jobs_to_sync:
            await self.job_repo.sync_canonical_job(job_id, now)

        self.last_changed_job_ids = sorted(changed_job_ids)

        logger.info(
            "Ingested source=%s (%s): seen=%d skipped_purged=%d new=%d updated=%d closed=%d pruned_tombstones=%d changed_jobs=%d",
            source.id,
            source.display_name,
            len(deduped_input),
            len(purged_external_ids),
            new_count,
            updated_count,
            closed_count,
            pruned_tombstones,
            len(self.last_changed_job_ids),
        )
        return IngestionSummary(
            seen=len(deduped_input),
            new=new_count,
            updated=updated_count,
            closed=closed_count,
        )

    def _build_posting(
        self,
        source: JobSource,
        raw: RawPosting,
        norm: NormalizedPosting,
        now: datetime,
    ) -> JobPosting:
        norm_title = normalize_title(norm.title)
        parsed_locs = parse_locations(norm.locations)
        loc_keys = extract_location_keys(parsed_locs)
        work_mode, work_mode_source = infer_work_mode(
            provider_work_mode=norm.work_mode,
            parsed_locations=parsed_locs,
            title=norm.title,
            description_text=norm.description_text,
        )
        url_norm = normalize_posting_url(norm.posting_url or raw.url)
        emp_type = norm.employment_type.value if norm.employment_type else None
        wm_val = work_mode.value if work_mode else None

        sal_min = norm.salary.min_amount if norm.salary else None
        sal_max = norm.salary.max_amount if norm.salary else None
        sal_curr = norm.salary.currency if norm.salary else None
        sal_int = norm.salary.interval if norm.salary else None

        content_hash = compute_content_hash(
            title_normalized=norm_title.normalized,
            location_keys=loc_keys,
            work_mode=wm_val,
            employment_type=emp_type,
            description_text=norm.description_text,
            salary_min=sal_min,
            salary_max=sal_max,
            salary_currency=sal_curr,
        )

        return JobPosting(
            source_id=source.id,
            external_id=norm.external_id,
            company_id=source.company_id,
            title=norm.title.strip(),
            title_normalized=norm_title.normalized,
            seniority=norm_title.seniority.value if norm_title.seniority else None,
            locations_raw=[loc.model_dump() for loc in norm.locations],
            locations_parsed=[loc.model_dump() for loc in parsed_locs],
            work_mode=wm_val,
            work_mode_source=work_mode_source,
            employment_type=emp_type,
            department=norm.department,
            requisition_id=norm.requisition_id,
            description_html=norm.description_html,
            description_text=norm.description_text,
            salary_min=sal_min,
            salary_max=sal_max,
            salary_currency=sal_curr,
            salary_interval=sal_int,
            posting_url=norm.posting_url or raw.url,
            apply_url=norm.apply_url or norm.posting_url or raw.url,
            url_normalized=url_norm,
            published_at=norm.published_at,
            content_hash=content_hash,
            status=JobStatus.OPEN,
            first_seen_at=now,
            last_seen_at=now,
            missed_scans=0,
            raw_payload=raw.payload,
            created_at=now,
            updated_at=now,
        )

    async def _link_or_create_canonical_job(
        self,
        posting: JobPosting,
        source: JobSource,
        now: datetime,
    ) -> UUID:
        candidates = await self.job_repo.load_dedupe_candidates(
            company_id=source.company_id,
            source_id=source.id,
            url_normalized=posting.url_normalized,
            requisition_id=posting.requisition_id,
            title_normalized=posting.title_normalized,
            seniority=posting.seniority,
            employment_type=posting.employment_type,
            fuzzy_title_threshold=self.settings.job_dedupe_fuzzy_title_threshold,
            filter_by_seniority=True,
        )
        blocked_ids = await self.job_repo.get_blocked_job_ids(posting.id)
        match = find_duplicate_match(
            posting,
            candidates,
            blocked_ids,
            fuzzy_title_threshold=self.settings.job_dedupe_fuzzy_title_threshold,
            fuzzy_desc_threshold=self.settings.job_dedupe_fuzzy_desc_threshold,
        )

        if match is not None:
            await self.job_repo.link_posting_to_job(posting.id, match.canonical_job_id)
            if match.is_repost:
                await self.job_repo.mark_job_repost(match.canonical_job_id)
            return match.canonical_job_id

        parsed_locs = [loc for loc in posting.locations_parsed if isinstance(loc, dict)]
        loc_keys = sorted(
            {str(loc["location_key"]) for loc in parsed_locs if loc.get("location_key")}
        )
        countries = sorted(
            {str(loc["country_code"]) for loc in parsed_locs if loc.get("country_code")}
        )
        new_job = Job(
            company_id=source.company_id,
            primary_posting_id=posting.id,
            title=posting.title,
            title_normalized=posting.title_normalized,
            seniority=posting.seniority,
            location_keys=loc_keys,
            countries=countries,
            work_mode=posting.work_mode,
            employment_type=posting.employment_type,
            status=JobStatus.OPEN,
            posting_count=1,
            is_repost=False,
            first_seen_at=posting.first_seen_at,
            last_seen_at=posting.last_seen_at,
            filter_decision=FilterDecision.PENDING,
            created_at=now,
            updated_at=now,
        )
        created = await self.job_repo.create_job(new_job)
        await self.job_repo.link_posting_to_job(posting.id, created.id)
        return created.id

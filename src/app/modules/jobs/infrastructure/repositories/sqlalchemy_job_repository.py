from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import func, or_, select, text, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.applications.infrastructure.models.application_model import (
    ApplicationModel,
)
from app.modules.companies.infrastructure.models.company_model import CompanyModel
from app.modules.filtering.infrastructure.models.filter_model import (
    JobDecisionOverrideModel,
    JobFilterEvaluationModel,
)
from app.modules.jobs.domain.entities.job_entity import (
    FilterDecision,
    Job,
    JobPosting,
    JobStatus,
)
from app.modules.jobs.domain.repository.job_repository import (
    JobDetailRow,
    JobEvaluationInput,
    JobListFilters,
    JobListRow,
    JobStatsData,
    LinkedPostingRow,
)
from app.modules.jobs.domain.services.dedupe import DedupeCandidate, select_primary_posting
from app.modules.jobs.infrastructure.models.job_model import (
    JobModel,
    JobPostingModel,
    JobUnmergePairModel,
)
from app.modules.sources.infrastructure.models.source_model import JobSourceModel
from app.shared.domain.pagination import Page, PageParams


class SqlAlchemyJobRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    @staticmethod
    def _to_job_entity(m: JobModel) -> Job:
        return Job(
            id=m.id,
            company_id=m.company_id,
            primary_posting_id=m.primary_posting_id,
            title=m.title,
            title_normalized=m.title_normalized,
            seniority=m.seniority,
            location_keys=list(m.location_keys or []),
            countries=list(m.countries or []),
            work_mode=m.work_mode,
            employment_type=m.employment_type,
            status=JobStatus(m.status),
            posting_count=m.posting_count,
            is_repost=m.is_repost,
            first_seen_at=m.first_seen_at,
            last_seen_at=m.last_seen_at,
            closed_at=m.closed_at,
            filter_decision=FilterDecision(m.filter_decision),
            created_at=m.created_at,
            updated_at=m.updated_at,
        )

    @staticmethod
    def _to_posting_entity(m: JobPostingModel) -> JobPosting:
        return JobPosting(
            id=m.id,
            source_id=m.source_id,
            external_id=m.external_id,
            canonical_job_id=m.canonical_job_id,
            company_id=m.company_id,
            title=m.title,
            title_normalized=m.title_normalized,
            seniority=m.seniority,
            locations_raw=list(m.locations_raw or []),
            locations_parsed=list(m.locations_parsed or []),
            work_mode=m.work_mode,
            work_mode_source=m.work_mode_source,
            employment_type=m.employment_type,
            department=m.department,
            requisition_id=m.requisition_id,
            description_html=m.description_html,
            description_text=m.description_text,
            salary_min=m.salary_min,
            salary_max=m.salary_max,
            salary_currency=m.salary_currency,
            salary_interval=m.salary_interval,
            posting_url=m.posting_url,
            apply_url=m.apply_url,
            url_normalized=m.url_normalized,
            published_at=m.published_at,
            content_hash=m.content_hash,
            status=JobStatus(m.status),
            first_seen_at=m.first_seen_at,
            last_seen_at=m.last_seen_at,
            content_changed_at=m.content_changed_at,
            closed_at=m.closed_at,
            missed_scans=m.missed_scans,
            raw_payload=dict(m.raw_payload or {}),
            created_at=m.created_at,
            updated_at=m.updated_at,
        )

    async def acquire_company_lock(self, company_id: UUID) -> None:
        await self.session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": f"fitpath:job_link:{company_id}"},
        )

    async def get_postings_by_source(
        self, source_id: UUID, external_ids: list[str]
    ) -> dict[str, JobPosting]:
        if not external_ids:
            return {}
        stmt = select(JobPostingModel).where(
            JobPostingModel.source_id == source_id,
            JobPostingModel.external_id.in_(external_ids),
        )
        rows = (await self.session.execute(stmt)).scalars().all()
        return {m.external_id: self._to_posting_entity(m) for m in rows}

    async def create_posting(self, posting: JobPosting) -> JobPosting:
        model = JobPostingModel(
            id=posting.id,
            source_id=posting.source_id,
            external_id=posting.external_id,
            canonical_job_id=posting.canonical_job_id,
            company_id=posting.company_id,
            title=posting.title,
            title_normalized=posting.title_normalized,
            seniority=posting.seniority,
            locations_raw=posting.locations_raw,
            locations_parsed=posting.locations_parsed,
            work_mode=posting.work_mode,
            work_mode_source=posting.work_mode_source,
            employment_type=posting.employment_type,
            department=posting.department,
            requisition_id=posting.requisition_id,
            description_html=posting.description_html,
            description_text=posting.description_text,
            salary_min=posting.salary_min,
            salary_max=posting.salary_max,
            salary_currency=posting.salary_currency,
            salary_interval=posting.salary_interval,
            posting_url=posting.posting_url,
            apply_url=posting.apply_url,
            url_normalized=posting.url_normalized,
            published_at=posting.published_at,
            content_hash=posting.content_hash,
            status=posting.status.value,
            first_seen_at=posting.first_seen_at,
            last_seen_at=posting.last_seen_at,
            content_changed_at=posting.content_changed_at,
            closed_at=posting.closed_at,
            missed_scans=posting.missed_scans,
            raw_payload=posting.raw_payload,
            created_at=posting.created_at,
            updated_at=posting.updated_at,
        )
        self.session.add(model)
        await self.session.flush()
        return self._to_posting_entity(model)

    async def update_posting(self, posting: JobPosting) -> JobPosting:
        model = await self.session.get(JobPostingModel, posting.id)
        if model is None:
            return await self.create_posting(posting)
        model.canonical_job_id = posting.canonical_job_id
        model.company_id = posting.company_id
        model.title = posting.title
        model.title_normalized = posting.title_normalized
        model.seniority = posting.seniority
        model.locations_raw = posting.locations_raw
        model.locations_parsed = posting.locations_parsed
        model.work_mode = posting.work_mode
        model.work_mode_source = posting.work_mode_source
        model.employment_type = posting.employment_type
        model.department = posting.department
        model.requisition_id = posting.requisition_id
        model.description_html = posting.description_html
        model.description_text = posting.description_text
        model.salary_min = posting.salary_min
        model.salary_max = posting.salary_max
        model.salary_currency = posting.salary_currency
        model.salary_interval = posting.salary_interval
        model.posting_url = posting.posting_url
        model.apply_url = posting.apply_url
        model.url_normalized = posting.url_normalized
        model.published_at = posting.published_at
        model.content_hash = posting.content_hash
        model.status = posting.status.value
        model.last_seen_at = posting.last_seen_at
        model.content_changed_at = posting.content_changed_at
        model.closed_at = posting.closed_at
        model.missed_scans = posting.missed_scans
        model.raw_payload = posting.raw_payload
        model.updated_at = posting.updated_at
        await self.session.flush()
        return self._to_posting_entity(model)

    async def touch_postings_last_seen(
        self, posting_ids: list[UUID], now: datetime
    ) -> None:
        if not posting_ids:
            return
        await self.session.execute(
            update(JobPostingModel)
            .where(JobPostingModel.id.in_(posting_ids))
            .values(last_seen_at=now, missed_scans=0, updated_at=now)
        )

    async def handle_missing_postings(
        self,
        source_id: UUID,
        seen_external_ids: set[str],
        *,
        closure_missed_scans: int,
        now: datetime,
    ) -> tuple[int, list[UUID]]:
        stmt = select(JobPostingModel).where(
            JobPostingModel.source_id == source_id,
            JobPostingModel.status == JobStatus.OPEN.value,
        )
        if seen_external_ids:
            stmt = stmt.where(JobPostingModel.external_id.not_in(seen_external_ids))

        missing_rows = (await self.session.execute(stmt)).scalars().all()
        closed_count = 0
        affected_job_ids: set[UUID] = set()

        for row in missing_rows:
            row.missed_scans = (row.missed_scans or 0) + 1
            row.updated_at = now
            if row.missed_scans >= closure_missed_scans:
                row.status = JobStatus.CLOSED.value
                row.closed_at = now
                closed_count += 1
                if row.canonical_job_id is not None:
                    affected_job_ids.add(row.canonical_job_id)

        await self.session.flush()
        return closed_count, list(affected_job_ids)

    async def load_dedupe_candidates(
        self,
        *,
        company_id: UUID | None,
        source_id: UUID,
        url_normalized: str,
        requisition_id: str | None,
        title_normalized: str,
    ) -> list[DedupeCandidate]:
        # Scope candidate lookup to the same company (or same source if company_id is NULL)
        scope_cond = (
            JobPostingModel.company_id == company_id
            if company_id is not None
            else JobPostingModel.source_id == source_id
        )

        match_conds: list[Any] = [
            JobPostingModel.title_normalized == title_normalized,
        ]
        if url_normalized:
            match_conds.append(JobPostingModel.url_normalized == url_normalized)
        if requisition_id:
            match_conds.append(JobPostingModel.requisition_id == requisition_id)
        if title_normalized:
            # pg_trgm similarity candidate pre-filter for L5 fuzzy matching
            match_conds.append(
                func.similarity(JobPostingModel.title_normalized, title_normalized) >= 0.55
            )

        posting_stmt = (
            select(JobPostingModel.canonical_job_id)
            .where(
                scope_cond,
                JobPostingModel.canonical_job_id.is_not(None),
                or_(*match_conds),
            )
            .distinct()
            .limit(40)
        )
        candidate_job_ids = [
            jid for jid in (await self.session.execute(posting_stmt)).scalars().all() if jid
        ]
        if not candidate_job_ids:
            return []

        jobs = (
            await self.session.execute(
                select(JobModel).where(JobModel.id.in_(candidate_job_ids))
            )
        ).scalars().all()

        linked_rows = (
            await self.session.execute(
                select(JobPostingModel).where(
                    JobPostingModel.canonical_job_id.in_(candidate_job_ids)
                )
            )
        ).scalars().all()

        postings_by_job: dict[UUID, list[JobPostingModel]] = {}
        for p in linked_rows:
            if p.canonical_job_id is not None:
                postings_by_job.setdefault(p.canonical_job_id, []).append(p)

        candidates: list[DedupeCandidate] = []
        for job in jobs:
            job_postings = postings_by_job.get(job.id, [])
            req_ids = frozenset(p.requisition_id for p in job_postings if p.requisition_id)
            urls = frozenset(p.url_normalized for p in job_postings if p.url_normalized)
            linked_meta: list[tuple[UUID, str, frozenset[str]]] = []
            primary_desc = ""
            for p in job_postings:
                p_keys = frozenset(
                    str(item.get("location_key"))
                    for item in (p.locations_parsed or [])
                    if item.get("location_key")
                )
                linked_meta.append((p.source_id, p.external_id, p_keys))
                if job.primary_posting_id == p.id or not primary_desc:
                    primary_desc = p.description_text or primary_desc

            candidates.append(
                DedupeCandidate(
                    job_id=job.id,
                    status=JobStatus(job.status),
                    title_normalized=job.title_normalized,
                    seniority=job.seniority,
                    employment_type=job.employment_type,
                    location_keys=frozenset(job.location_keys or []),
                    requisition_ids=req_ids,
                    urls_normalized=urls,
                    primary_description_text=primary_desc,
                    linked_postings=tuple(linked_meta),
                )
            )
        return candidates

    async def get_blocked_job_ids(self, posting_id: UUID) -> set[UUID]:
        rows = (
            await self.session.execute(
                select(JobUnmergePairModel.blocked_job_id).where(
                    JobUnmergePairModel.posting_id == posting_id
                )
            )
        ).scalars().all()
        return set(rows)

    async def create_job(self, job: Job) -> Job:
        model = JobModel(
            id=job.id,
            company_id=job.company_id,
            primary_posting_id=job.primary_posting_id,
            title=job.title,
            title_normalized=job.title_normalized,
            seniority=job.seniority,
            location_keys=job.location_keys,
            countries=job.countries,
            work_mode=job.work_mode,
            employment_type=job.employment_type,
            status=job.status.value,
            posting_count=job.posting_count,
            is_repost=job.is_repost,
            first_seen_at=job.first_seen_at,
            last_seen_at=job.last_seen_at,
            closed_at=job.closed_at,
            filter_decision=job.filter_decision.value,
            created_at=job.created_at,
            updated_at=job.updated_at,
        )
        self.session.add(model)
        await self.session.flush()
        return self._to_job_entity(model)

    async def get_job_by_id(self, job_id: UUID) -> Job | None:
        model = await self.session.get(JobModel, job_id)
        return self._to_job_entity(model) if model is not None else None

    async def get_posting_by_id(self, posting_id: UUID) -> JobPosting | None:
        model = await self.session.get(JobPostingModel, posting_id)
        return self._to_posting_entity(model) if model is not None else None

    async def link_posting_to_job(self, posting_id: UUID, job_id: UUID) -> None:
        await self.session.execute(
            update(JobPostingModel)
            .where(JobPostingModel.id == posting_id)
            .values(canonical_job_id=job_id)
        )

    async def mark_job_repost(self, job_id: UUID) -> None:
        await self.session.execute(
            update(JobModel).where(JobModel.id == job_id).values(is_repost=True)
        )

    async def sync_canonical_job(self, job_id: UUID, now: datetime) -> Job | None:
        job_model = await self.session.get(JobModel, job_id)
        if job_model is None:
            return None

        posting_models = (
            await self.session.execute(
                select(JobPostingModel).where(JobPostingModel.canonical_job_id == job_id)
            )
        ).scalars().all()
        if not posting_models:
            job_model.posting_count = 0
            job_model.status = JobStatus.CLOSED.value
            job_model.closed_at = job_model.closed_at or now
            job_model.updated_at = now
            await self.session.flush()
            return self._to_job_entity(job_model)

        entities = [self._to_posting_entity(m) for m in posting_models]
        primary = select_primary_posting(entities)

        all_loc_keys: set[str] = set()
        all_countries: set[str] = set()
        for p in entities:
            for loc in p.locations_parsed:
                lk = loc.get("location_key")
                if isinstance(lk, str) and lk:
                    all_loc_keys.add(lk)
                cc = loc.get("country_code")
                if isinstance(cc, str) and cc:
                    all_countries.add(cc)

        any_open = any(p.status == JobStatus.OPEN for p in entities)
        job_model.primary_posting_id = primary.id
        job_model.title = primary.title
        job_model.title_normalized = primary.title_normalized
        job_model.seniority = primary.seniority
        job_model.work_mode = primary.work_mode
        job_model.employment_type = primary.employment_type
        job_model.location_keys = sorted(all_loc_keys)
        job_model.countries = sorted(all_countries)
        job_model.posting_count = len(entities)
        job_model.first_seen_at = min(p.first_seen_at for p in entities)
        job_model.last_seen_at = max(p.last_seen_at for p in entities)
        if any_open:
            job_model.status = JobStatus.OPEN.value
            job_model.closed_at = None
        else:
            job_model.status = JobStatus.CLOSED.value
            job_model.closed_at = job_model.closed_at or now
        job_model.updated_at = now

        await self.session.flush()
        return self._to_job_entity(job_model)

    async def update_job_filter_decision(
        self, job_id: UUID, decision: FilterDecision
    ) -> None:
        await self.session.execute(
            update(JobModel)
            .where(JobModel.id == job_id)
            .values(filter_decision=decision.value)
        )

    async def list_jobs(
        self,
        filters: JobListFilters,
        params: PageParams,
    ) -> Page[JobListRow]:
        base = (
            select(
                JobModel,
                CompanyModel.name.label("company_name"),
                CompanyModel.logo_url.label("company_logo_url"),
                JobPostingModel.apply_url.label("apply_url"),
                JobPostingModel.posting_url.label("posting_url"),
                JobPostingModel.locations_raw.label("locations_raw"),
                JobPostingModel.salary_min.label("salary_min"),
                JobPostingModel.salary_max.label("salary_max"),
                JobPostingModel.salary_currency.label("salary_currency"),
                JobPostingModel.salary_interval.label("salary_interval"),
                JobFilterEvaluationModel.rule_results.label("rule_results"),
                JobFilterEvaluationModel.extracted_facts.label("extracted_facts"),
                JobDecisionOverrideModel.decision.label("override_decision"),
                JobDecisionOverrideModel.note.label("override_note"),
                ApplicationModel.id.label("application_id"),
                ApplicationModel.status.label("application_status"),
            )
            .outerjoin(CompanyModel, JobModel.company_id == CompanyModel.id)
            .outerjoin(JobPostingModel, JobModel.primary_posting_id == JobPostingModel.id)
            .outerjoin(JobFilterEvaluationModel, JobModel.id == JobFilterEvaluationModel.job_id)
            .outerjoin(JobDecisionOverrideModel, JobModel.id == JobDecisionOverrideModel.job_id)
            .outerjoin(ApplicationModel, JobModel.id == ApplicationModel.job_id)
        )

        conds: list[Any] = []
        if filters.decision is not None:
            conds.append(JobModel.filter_decision == filters.decision.value)
        if filters.status is not None:
            conds.append(JobModel.status == filters.status.value)
        if filters.company_id is not None:
            conds.append(JobModel.company_id == filters.company_id)
        if filters.source_id is not None:
            source_subq = select(JobPostingModel.canonical_job_id).where(
                JobPostingModel.source_id == filters.source_id,
                JobPostingModel.canonical_job_id.is_not(None),
            )
            conds.append(JobModel.id.in_(source_subq))
        if filters.work_mode is not None:
            conds.append(JobModel.work_mode == filters.work_mode)
        if filters.country is not None:
            conds.append(JobModel.countries.contains([filters.country.upper()]))
        if filters.query:
            q_like = f"%{filters.query.strip().lower()}%"
            conds.append(
                or_(
                    JobModel.title_normalized.ilike(q_like),
                    CompanyModel.name.ilike(q_like),
                )
            )
        if filters.rejected_by:
            conds.append(
                JobFilterEvaluationModel.rule_results.contains(
                    [{"rule": filters.rejected_by, "outcome": "reject"}]
                )
            )
        if filters.first_seen_after is not None:
            conds.append(JobModel.first_seen_at >= filters.first_seen_after)

        should_exclude_applied = (
            filters.exclude_applied
            if filters.exclude_applied is not None
            else filters.decision in {FilterDecision.RELEVANT, FilterDecision.NEEDS_REVIEW}
        )
        if should_exclude_applied:
            conds.append(ApplicationModel.id.is_(None))

        if conds:
            base = base.where(*conds)

        count_stmt = select(func.count()).select_from(base.subquery())
        total = int((await self.session.execute(count_stmt)).scalar_one())

        if filters.sort == "company":
            order_cols: tuple[Any, ...] = (
                CompanyModel.name.asc().nulls_last(),
                JobModel.first_seen_at.desc(),
            )
        elif filters.sort == "title":
            order_cols = (JobModel.title.asc(), JobModel.first_seen_at.desc())
        else:
            order_cols = (JobModel.first_seen_at.desc(), JobModel.id.desc())

        rows = (
            await self.session.execute(
                base.order_by(*order_cols).limit(params.size).offset(params.offset)
            )
        ).all()

        items = [
            JobListRow(
                job=self._to_job_entity(row[0]),
                company_name=row.company_name,
                company_logo_url=row.company_logo_url,
                apply_url=row.apply_url,
                posting_url=row.posting_url,
                locations_raw=list(row.locations_raw or []),
                salary_min=row.salary_min,
                salary_max=row.salary_max,
                salary_currency=row.salary_currency,
                salary_interval=row.salary_interval,
                rule_results=list(row.rule_results or []),
                extracted_facts=dict(row.extracted_facts or {}),
                has_override=row.override_decision is not None,
                override_decision=(
                    FilterDecision(row.override_decision) if row.override_decision else None
                ),
                override_note=row.override_note,
                application_id=row.application_id,
                application_status=row.application_status,
            )
            for row in rows
        ]
        return Page.create(items=items, total=total, params=params)

    async def get_job_detail(self, job_id: UUID) -> JobDetailRow | None:
        job_model = await self.session.get(JobModel, job_id)
        if job_model is None:
            return None

        company = (
            await self.session.get(CompanyModel, job_model.company_id)
            if job_model.company_id
            else None
        )

        posting_rows = (
            await self.session.execute(
                select(
                    JobPostingModel,
                    JobSourceModel.display_name,
                    JobSourceModel.provider_kind,
                )
                .outerjoin(JobSourceModel, JobPostingModel.source_id == JobSourceModel.id)
                .where(JobPostingModel.canonical_job_id == job_id)
                .order_by(JobPostingModel.first_seen_at.asc())
            )
        ).all()

        linked: list[LinkedPostingRow] = []
        primary_posting: JobPosting | None = None
        for p_model, src_name, src_kind in posting_rows:
            p_entity = self._to_posting_entity(p_model)
            linked.append(
                LinkedPostingRow(
                    posting=p_entity,
                    source_display_name=src_name,
                    source_provider_kind=src_kind,
                )
            )
            if job_model.primary_posting_id == p_entity.id:
                primary_posting = p_entity
        if primary_posting is None and linked:
            primary_posting = linked[0].posting

        eval_model = await self.session.get(JobFilterEvaluationModel, job_id)
        override_model = await self.session.get(JobDecisionOverrideModel, job_id)
        app_row = (
            await self.session.execute(
                select(ApplicationModel.id, ApplicationModel.status)
                .where(ApplicationModel.job_id == job_id)
                .limit(1)
            )
        ).one_or_none()

        return JobDetailRow(
            job=self._to_job_entity(job_model),
            company_name=company.name if company else None,
            company_logo_url=company.logo_url if company else None,
            company_website_domain=company.website_domain if company else None,
            primary_posting=primary_posting,
            postings=linked,
            evaluation_decision=(
                FilterDecision(eval_model.decision) if eval_model else None
            ),
            rule_results=list(eval_model.rule_results or []) if eval_model else [],
            extracted_facts=dict(eval_model.extracted_facts or {}) if eval_model else {},
            evaluated_at=eval_model.evaluated_at if eval_model else None,
            profile_version=eval_model.profile_version if eval_model else None,
            rules_version=eval_model.rules_version if eval_model else None,
            override_decision=(
                FilterDecision(override_model.decision) if override_model else None
            ),
            override_note=override_model.note if override_model else None,
            application_id=app_row[0] if app_row else None,
            application_status=app_row[1] if app_row else None,
        )

    async def get_stats(self, now: datetime) -> JobStatsData:
        status_rows = (
            await self.session.execute(
                select(JobModel.status, func.count()).group_by(JobModel.status)
            )
        ).all()
        status_counts = {str(s): int(c) for s, c in status_rows}
        total_open = status_counts.get(JobStatus.OPEN.value, 0)
        total_closed = status_counts.get(JobStatus.CLOSED.value, 0)

        decision_rows = (
            await self.session.execute(
                select(JobModel.filter_decision, func.count())
                .outerjoin(ApplicationModel, JobModel.id == ApplicationModel.job_id)
                .where(
                    JobModel.status == JobStatus.OPEN.value,
                    or_(
                        ApplicationModel.id.is_(None),
                        JobModel.filter_decision.not_in(
                            [FilterDecision.RELEVANT.value, FilterDecision.NEEDS_REVIEW.value]
                        ),
                    ),
                )
                .group_by(JobModel.filter_decision)
            )
        ).all()
        by_decision = {
            FilterDecision.RELEVANT.value: 0,
            FilterDecision.NEEDS_REVIEW.value: 0,
            FilterDecision.REJECTED.value: 0,
            FilterDecision.PENDING.value: 0,
        }
        for dec, cnt in decision_rows:
            by_decision[str(dec)] = int(cnt)

        today_cutoff = now - timedelta(hours=24)
        week_cutoff = now - timedelta(days=7)
        new_today = int(
            (
                await self.session.execute(
                    select(func.count())
                    .select_from(JobModel)
                    .where(
                        JobModel.status == JobStatus.OPEN.value,
                        JobModel.first_seen_at >= today_cutoff,
                    )
                )
            ).scalar_one()
        )
        new_last_7_days = int(
            (
                await self.session.execute(
                    select(func.count())
                    .select_from(JobModel)
                    .where(
                        JobModel.status == JobStatus.OPEN.value,
                        JobModel.first_seen_at >= week_cutoff,
                    )
                )
            ).scalar_one()
        )

        # Top rejection rules among open rejected jobs
        rej_rows = (
            await self.session.execute(
                text(
                    """
                    SELECT elem->>'rule' AS rule, COUNT(*) AS cnt
                    FROM job_filter_evaluations e
                    JOIN jobs j ON j.id = e.job_id
                    CROSS JOIN LATERAL jsonb_array_elements(e.rule_results) AS elem
                    WHERE j.status = 'open'
                      AND elem->>'outcome' = 'reject'
                    GROUP BY elem->>'rule'
                    ORDER BY cnt DESC
                    LIMIT 10
                    """
                )
            )
        ).all()
        top_rejection_rules = [{"rule": str(r), "count": int(c)} for r, c in rej_rows]

        return JobStatsData(
            total_open=total_open,
            total_closed=total_closed,
            by_decision=by_decision,
            top_rejection_rules=top_rejection_rules,
            new_today=new_today,
            new_last_7_days=new_last_7_days,
        )

    async def get_evaluation_inputs(
        self, job_ids: list[UUID]
    ) -> list[JobEvaluationInput]:
        if not job_ids:
            return []
        rows = (
            await self.session.execute(
                select(JobModel, JobPostingModel, CompanyModel.name)
                .join(JobPostingModel, JobModel.primary_posting_id == JobPostingModel.id)
                .outerjoin(CompanyModel, JobModel.company_id == CompanyModel.id)
                .where(JobModel.id.in_(job_ids))
            )
        ).all()
        return [
            JobEvaluationInput(
                job=self._to_job_entity(j),
                primary_posting=self._to_posting_entity(p),
                company_name=c_name,
                linked_location_keys=list(j.location_keys or []),
            )
            for j, p, c_name in rows
        ]

    async def list_open_job_ids(
        self, *, limit: int = 200, offset: int = 0
    ) -> list[UUID]:
        rows = (
            await self.session.execute(
                select(JobModel.id)
                .where(JobModel.status == JobStatus.OPEN.value)
                .order_by(JobModel.first_seen_at.desc(), JobModel.id.desc())
                .limit(limit)
                .offset(offset)
            )
        ).scalars().all()
        return list(rows)

    async def list_stale_open_job_ids(
        self,
        *,
        user_id: UUID,
        profile_version: int,
        rules_version: int,
        limit: int = 200,
    ) -> list[UUID]:
        stmt = (
            select(JobModel.id)
            .outerjoin(
                JobFilterEvaluationModel,
                (JobModel.id == JobFilterEvaluationModel.job_id)
                & (JobFilterEvaluationModel.user_id == user_id),
            )
            .where(
                JobModel.status == JobStatus.OPEN.value,
                JobModel.primary_posting_id.is_not(None),
                or_(
                    JobFilterEvaluationModel.job_id.is_(None),
                    JobFilterEvaluationModel.profile_version != profile_version,
                    JobFilterEvaluationModel.rules_version != rules_version,
                ),
            )
            .order_by(JobModel.first_seen_at.desc())
            .limit(limit)
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def unmerge_posting(
        self, job_id: UUID, posting_id: UUID, now: datetime
    ) -> Job | None:
        posting_model = await self.session.get(JobPostingModel, posting_id)
        if posting_model is None or posting_model.canonical_job_id != job_id:
            return None

        # Record unmerge block pair idempotently so L4/L5 won't re-merge
        stmt = (
            pg_insert(JobUnmergePairModel)
            .values(posting_id=posting_id, blocked_job_id=job_id, created_at=now)
            .on_conflict_do_nothing(
                constraint="uq_job_unmerge_pairs_posting_job"
            )
        )
        await self.session.execute(stmt)

        posting = self._to_posting_entity(posting_model)
        loc_keys = sorted(
            {
                str(loc["location_key"])
                for loc in posting.locations_parsed
                if loc.get("location_key")
            }
        )
        countries = sorted(
            {
                str(loc["country_code"])
                for loc in posting.locations_parsed
                if loc.get("country_code")
            }
        )

        new_job = Job(
            company_id=posting.company_id,
            primary_posting_id=posting.id,
            title=posting.title,
            title_normalized=posting.title_normalized,
            seniority=posting.seniority,
            location_keys=loc_keys,
            countries=countries,
            work_mode=posting.work_mode,
            employment_type=posting.employment_type,
            status=posting.status,
            posting_count=1,
            is_repost=False,
            first_seen_at=posting.first_seen_at,
            last_seen_at=posting.last_seen_at,
            closed_at=posting.closed_at,
            filter_decision=FilterDecision.PENDING,
            created_at=now,
            updated_at=now,
        )
        created = await self.create_job(new_job)
        await self.link_posting_to_job(posting.id, created.id)
        await self.sync_canonical_job(job_id, now)
        return created

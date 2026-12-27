from uuid import UUID

from app.modules.filtering.domain.entities.filter_entity import JobDecisionOverride
from app.modules.filtering.domain.repository.filter_repository import FilterRepository
from app.modules.filtering.domain.services.queue import FilteringQueue
from app.modules.jobs.domain.entities.job_entity import (
    FilterDecision,
    Job,
    JobStatus,
)
from app.modules.jobs.domain.repository.job_repository import (
    JobDetailRow,
    JobListFilters,
    JobListRow,
    JobRepository,
    JobStatsData,
)
from app.shared.domain.clock import Clock, SystemClock
from app.shared.domain.exceptions import NotFoundException, ValidationException
from app.shared.domain.pagination import Page, PageParams
from app.shared.domain.uow import UnitOfWork


class JobService:
    def __init__(
        self,
        *,
        job_repo: JobRepository,
        filter_repo: FilterRepository,
        uow: UnitOfWork,
        filtering_queue: FilteringQueue | None = None,
        clock: Clock | None = None,
    ) -> None:
        self.job_repo = job_repo
        self.filter_repo = filter_repo
        self.uow = uow
        self.filtering_queue = filtering_queue
        self.clock: Clock = clock or SystemClock()

    async def list_jobs(
        self,
        filters: JobListFilters,
        params: PageParams,
    ) -> Page[JobListRow]:
        return await self.job_repo.list_jobs(filters, params)

    async def get_job_detail(self, job_id: UUID) -> JobDetailRow:
        detail = await self.job_repo.get_job_detail(job_id)
        if detail is None:
            raise NotFoundException("Job", str(job_id))
        return detail

    async def get_stats(self) -> JobStatsData:
        return await self.job_repo.get_stats(self.clock.now())

    async def set_override(
        self,
        *,
        user_id: UUID,
        job_id: UUID,
        decision: FilterDecision,
        note: str | None = None,
    ) -> JobDecisionOverride:
        if decision not in {FilterDecision.RELEVANT, FilterDecision.REJECTED}:
            raise ValidationException(
                "Manual override decision must be 'relevant' or 'rejected'."
            )

        job = await self.job_repo.get_job_by_id(job_id)
        if job is None:
            raise NotFoundException("Job", str(job_id))

        now = self.clock.now()
        override = JobDecisionOverride(
            job_id=job_id,
            user_id=user_id,
            decision=decision,
            note=note.strip() if note and note.strip() else None,
            created_at=now,
            updated_at=now,
        )
        saved = await self.filter_repo.upsert_override(override)
        await self.job_repo.update_job_filter_decision(job_id, decision)
        await self.uow.commit()
        return saved

    async def bulk_set_override(
        self,
        *,
        user_id: UUID,
        job_ids: list[UUID],
        decision: FilterDecision,
        note: str | None = None,
    ) -> int:
        if decision not in {FilterDecision.RELEVANT, FilterDecision.REJECTED}:
            raise ValidationException(
                "Manual override decision must be 'relevant' or 'rejected'."
            )

        now = self.clock.now()
        cleaned_note = note.strip() if note and note.strip() else None
        updated = 0
        seen: set[UUID] = set()

        for job_id in job_ids:
            if job_id in seen:
                continue
            seen.add(job_id)
            job = await self.job_repo.get_job_by_id(job_id)
            if job is None:
                continue
            override = JobDecisionOverride(
                job_id=job_id,
                user_id=user_id,
                decision=decision,
                note=cleaned_note,
                created_at=now,
                updated_at=now,
            )
            await self.filter_repo.upsert_override(override)
            await self.job_repo.update_job_filter_decision(job_id, decision)
            updated += 1

        if updated > 0:
            await self.uow.commit()
        return updated

    async def delete_override(self, *, job_id: UUID) -> None:
        job = await self.job_repo.get_job_by_id(job_id)
        if job is None:
            raise NotFoundException("Job", str(job_id))

        await self.filter_repo.delete_override(job_id)
        evaluation = await self.filter_repo.get_evaluation(job_id)
        ai_eval = await self.filter_repo.get_ai_evaluation(job_id)
        if evaluation is None:
            restored = FilterDecision.PENDING
        elif evaluation.decision == FilterDecision.REJECTED:
            restored = FilterDecision.REJECTED
        elif ai_eval is not None and ai_eval.profile_version == evaluation.profile_version:
            restored = ai_eval.decision
        else:
            restored = evaluation.decision
        await self.job_repo.update_job_filter_decision(job_id, restored)
        await self.uow.commit()

    async def unmerge_posting(self, *, job_id: UUID, posting_id: UUID) -> Job:
        job = await self.job_repo.get_job_by_id(job_id)
        if job is None:
            raise NotFoundException("Job", str(job_id))
        if job.posting_count <= 1:
            raise ValidationException(
                "Cannot unmerge a job that only has a single linked posting."
            )

        now = self.clock.now()
        created = await self.job_repo.unmerge_posting(job_id, posting_id, now)
        if created is None:
            raise NotFoundException("JobPosting", str(posting_id))

        await self.uow.commit()

        if self.filtering_queue is not None:
            await self.filtering_queue.enqueue_evaluate_jobs([job_id, created.id])
        return created

    async def delete_rejected_jobs(
        self, *, status: JobStatus | None = None
    ) -> tuple[int, int]:
        deleted_jobs, deleted_postings = await self.job_repo.delete_rejected_jobs(
            status=status,
            now=self.clock.now(),
        )
        if deleted_jobs > 0 or deleted_postings > 0:
            await self.uow.commit()
        return deleted_jobs, deleted_postings

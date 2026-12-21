from datetime import timedelta
import logging
from uuid import UUID

from app.modules.sources.domain.repository.source_repository import JobSourceRepository
from app.modules.sources.domain.services.queue import ScanQueue
from app.shared.domain.clock import Clock, SystemClock
from app.shared.domain.uow import UnitOfWork

logger = logging.getLogger(__name__)


class DispatchDueSourcesUseCase:
    """Find due enabled sources and enqueue scan tasks with per-source queueing locks."""

    def __init__(
        self,
        *,
        source_repo: JobSourceRepository,
        scan_queue: ScanQueue,
        uow: UnitOfWork,
        clock: Clock | None = None,
    ) -> None:
        self.source_repo = source_repo
        self.scan_queue = scan_queue
        self.uow = uow
        self.clock: Clock = clock or SystemClock()

    async def execute(self, *, limit: int = 50) -> list[UUID]:
        now = self.clock.now()
        due_sources = await self.source_repo.claim_due_sources(now=now, limit=limit)
        dispatched: list[UUID] = []

        for source in due_sources:
            # Advance next_scan_at slightly so another tick doesn't re-claim before scan starts
            source.next_scan_at = now + timedelta(minutes=source.scan_interval_minutes)
            await self.source_repo.update(source)
            dispatched.append(source.id)

        if dispatched:
            await self.uow.commit()

        enqueued: list[UUID] = []
        for source_id in dispatched:
            if await self.scan_queue.enqueue_scan(source_id):
                enqueued.append(source_id)

        if enqueued:
            logger.info("Dispatched %d due source scans.", len(enqueued))
        return enqueued

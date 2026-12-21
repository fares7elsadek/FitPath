import logging
from uuid import UUID

import procrastinate
from procrastinate.exceptions import AlreadyEnqueued

logger = logging.getLogger(__name__)


class ProcrastinateScanQueue:
    """Procrastinate-backed implementation of ScanQueue with per-source locking."""

    SCAN_TASK_NAME = "sources:scan_source"

    def __init__(self, procrastinate_app: procrastinate.App) -> None:
        self._app = procrastinate_app

    async def enqueue_scan(self, source_id: UUID) -> bool:
        lock_key = f"scan:{source_id}"
        task = self._app.tasks[self.SCAN_TASK_NAME]
        try:
            await task.configure(
                queueing_lock=lock_key,
                lock=lock_key,
            ).defer_async(source_id=str(source_id))
            return True
        except AlreadyEnqueued:
            logger.info("Scan for source %s is already enqueued (lock=%s).", source_id, lock_key)
            return False

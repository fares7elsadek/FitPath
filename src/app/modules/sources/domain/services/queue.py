from typing import Protocol
from uuid import UUID


class ScanQueue(Protocol):
    """Abstraction over the background task queue for enqueueing source scans."""

    async def enqueue_scan(self, source_id: UUID) -> bool:
        """Enqueue a scan for `source_id`. Returns False if already queued."""
        ...

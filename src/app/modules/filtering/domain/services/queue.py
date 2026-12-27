from typing import Protocol
from uuid import UUID


class FilteringQueue(Protocol):
    async def enqueue_evaluate_jobs(self, job_ids: list[UUID]) -> bool: ...

    async def enqueue_reevaluate_all(self, user_id: UUID) -> bool: ...

    async def enqueue_ai_evaluate_pending(self, user_id: UUID) -> bool: ...

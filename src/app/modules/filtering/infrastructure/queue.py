from uuid import UUID

import procrastinate
from procrastinate.exceptions import AlreadyEnqueued


class ProcrastinateFilteringQueue:
    def __init__(self, app: procrastinate.App) -> None:
        self._app = app

    async def enqueue_evaluate_jobs(self, job_ids: list[UUID]) -> bool:
        if not job_ids:
            return False
        await self._app.configure_task(
            name="filtering:evaluate_jobs",
            queue="filtering",
        ).defer_async(job_ids=[str(jid) for jid in job_ids])
        return True

    async def enqueue_reevaluate_all(self, user_id: UUID) -> bool:
        try:
            await self._app.configure_task(
                name="filtering:reevaluate_all",
                queue="filtering",
                queueing_lock=f"reevaluate-all:{user_id}",
            ).defer_async(user_id=str(user_id))
            return True
        except AlreadyEnqueued:
            return False

    async def enqueue_ai_evaluate_pending(self, user_id: UUID) -> bool:
        try:
            await self._app.configure_task(
                name="filtering:evaluate_ai_pending",
                queue="ai_filtering",
                queueing_lock=f"fitpathy-ai:{user_id}",
            ).defer_async(user_id=str(user_id))
            return True
        except AlreadyEnqueued:
            return False

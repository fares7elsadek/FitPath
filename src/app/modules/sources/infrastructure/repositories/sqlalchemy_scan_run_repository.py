from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.sources.domain.entities.source_entity import ScanRun
from app.modules.sources.infrastructure.models.scan_run_model import ScanRunModel
from app.shared.domain.exceptions import NotFoundException
from app.shared.domain.pagination import PageParams


class SqlAlchemyScanRunRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(self, run: ScanRun) -> ScanRun:
        data = run.model_dump()
        data["status"] = run.status.value
        model = ScanRunModel(**data)
        self.session.add(model)
        await self.session.flush()
        await self.session.refresh(model)
        return ScanRun.model_validate(model)

    async def update(self, run: ScanRun) -> ScanRun:
        model = await self.session.scalar(select(ScanRunModel).where(ScanRunModel.id == run.id))
        if model is None:
            raise NotFoundException("scan run", run.id)

        model.finished_at = run.finished_at
        model.status = run.status.value
        model.is_complete = run.is_complete
        model.postings_seen = run.postings_seen
        model.postings_new = run.postings_new
        model.postings_updated = run.postings_updated
        model.postings_closed = run.postings_closed
        model.http_requests = run.http_requests
        model.error_type = run.error_type
        model.error_detail = run.error_detail

        await self.session.flush()
        await self.session.refresh(model)
        return ScanRun.model_validate(model)

    async def get_by_id(self, run_id: UUID) -> ScanRun | None:
        stmt = select(ScanRunModel).where(ScanRunModel.id == run_id)
        model = await self.session.scalar(stmt)
        return ScanRun.model_validate(model) if model is not None else None

    async def list_by_source(
        self,
        source_id: UUID,
        params: PageParams,
    ) -> tuple[list[ScanRun], int]:
        total = int(
            (
                await self.session.scalar(
                    select(func.count(ScanRunModel.id)).where(ScanRunModel.source_id == source_id)
                )
            )
            or 0
        )
        rows = (
            await self.session.scalars(
                select(ScanRunModel)
                .where(ScanRunModel.source_id == source_id)
                .order_by(ScanRunModel.started_at.desc())
                .offset(params.offset)
                .limit(params.limit)
            )
        ).all()
        return [ScanRun.model_validate(r) for r in rows], total

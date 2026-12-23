from datetime import UTC, datetime, timedelta
from typing import Any, cast
from uuid import UUID

from sqlalchemy import case, delete, func, or_, select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.sources.domain.entities.source_entity import JobSource, ProviderKind
from app.modules.sources.infrastructure.models.source_model import JobSourceModel
from app.shared.domain.exceptions import NotFoundException
from app.shared.domain.pagination import PageParams


class SqlAlchemyJobSourceRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(self, source: JobSource) -> JobSource:
        data = source.model_dump()
        data["provider_kind"] = source.provider_kind.value
        model = JobSourceModel(**data)
        self.session.add(model)
        await self.session.flush()
        await self.session.refresh(model)
        return JobSource.model_validate(model)

    async def get_by_id(self, source_id: UUID) -> JobSource | None:
        stmt = select(JobSourceModel).where(JobSourceModel.id == source_id)
        model = await self.session.scalar(stmt)
        return JobSource.model_validate(model) if model is not None else None

    async def get_by_provider_key(
        self,
        provider_kind: ProviderKind,
        provider_key: str,
    ) -> JobSource | None:
        stmt = select(JobSourceModel).where(
            JobSourceModel.provider_kind == provider_kind.value,
            JobSourceModel.provider_key == provider_key,
        )
        model = await self.session.scalar(stmt)
        return JobSource.model_validate(model) if model is not None else None

    async def list_sources(
        self,
        params: PageParams,
        *,
        enabled: bool | None = None,
        provider_kind: ProviderKind | None = None,
        company_id: UUID | None = None,
    ) -> tuple[list[JobSource], int]:
        base = select(JobSourceModel)
        count_stmt = select(func.count(JobSourceModel.id))

        if enabled is not None:
            base = base.where(JobSourceModel.enabled == enabled)
            count_stmt = count_stmt.where(JobSourceModel.enabled == enabled)
        if provider_kind is not None:
            base = base.where(JobSourceModel.provider_kind == provider_kind.value)
            count_stmt = count_stmt.where(JobSourceModel.provider_kind == provider_kind.value)
        if company_id is not None:
            base = base.where(JobSourceModel.company_id == company_id)
            count_stmt = count_stmt.where(JobSourceModel.company_id == company_id)

        total = int((await self.session.scalar(count_stmt)) or 0)
        rows = (
            await self.session.scalars(
                base.order_by(JobSourceModel.created_at.desc())
                .offset(params.offset)
                .limit(params.limit)
            )
        ).all()
        return [JobSource.model_validate(r) for r in rows], total

    async def update(self, source: JobSource) -> JobSource:
        model = await self.session.scalar(
            select(JobSourceModel).where(JobSourceModel.id == source.id)
        )
        if model is None:
            raise NotFoundException("job source", source.id)

        model.company_id = source.company_id
        model.provider_kind = source.provider_kind.value
        model.provider_key = source.provider_key
        model.display_name = source.display_name
        model.careers_url = source.careers_url
        model.config = dict(source.config)
        model.enabled = source.enabled
        model.scan_interval_minutes = source.scan_interval_minutes
        model.next_scan_at = source.next_scan_at
        model.last_scan_started_at = source.last_scan_started_at
        model.last_success_at = source.last_success_at
        model.last_error_at = source.last_error_at
        model.last_error = source.last_error
        model.consecutive_failures = source.consecutive_failures
        model.last_posting_count = source.last_posting_count
        model.provider_state = dict(source.provider_state)
        model.updated_at = datetime.now(UTC)

        await self.session.flush()
        await self.session.refresh(model)
        return JobSource.model_validate(model)

    async def delete(self, source_id: UUID) -> bool:
        stmt = delete(JobSourceModel).where(JobSourceModel.id == source_id)
        result = cast(CursorResult[Any], await self.session.execute(stmt))
        return (result.rowcount or 0) > 0

    async def claim_due_sources(
        self,
        now: datetime,
        limit: int = 50,
    ) -> list[JobSource]:
        stmt = (
            select(JobSourceModel)
            .where(
                JobSourceModel.enabled.is_(True),
                or_(
                    JobSourceModel.next_scan_at.is_(None),
                    JobSourceModel.next_scan_at <= now,
                ),
            )
            .order_by(JobSourceModel.next_scan_at.asc().nulls_first())
            .limit(limit)
            .with_for_update(skip_locked=True)
        )
        rows = (await self.session.scalars(stmt)).all()
        return [JobSource.model_validate(r) for r in rows]

    async def update_scan_interval_all(
        self,
        *,
        scan_interval_minutes: int,
        now: datetime,
        only_enabled: bool = False,
    ) -> int:
        next_at = now + timedelta(minutes=scan_interval_minutes)
        stmt = update(JobSourceModel).values(
            scan_interval_minutes=scan_interval_minutes,
            next_scan_at=case(
                (
                    JobSourceModel.enabled.is_(True),
                    case(
                        (JobSourceModel.last_scan_started_at.is_(None), now),
                        else_=next_at,
                    ),
                ),
                else_=None,
            ),
            updated_at=now,
        )
        if only_enabled:
            stmt = stmt.where(JobSourceModel.enabled.is_(True))
        result = cast(CursorResult[Any], await self.session.execute(stmt))
        await self.session.flush()
        return int(result.rowcount or 0)

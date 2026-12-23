from datetime import datetime
from typing import Protocol
from uuid import UUID

from app.modules.sources.domain.entities.source_entity import JobSource, ProviderKind
from app.shared.domain.pagination import PageParams


class JobSourceRepository(Protocol):
    async def create(self, source: JobSource) -> JobSource: ...

    async def get_by_id(self, source_id: UUID) -> JobSource | None: ...

    async def get_by_provider_key(
        self,
        provider_kind: ProviderKind,
        provider_key: str,
    ) -> JobSource | None: ...

    async def list_sources(
        self,
        params: PageParams,
        *,
        enabled: bool | None = None,
        provider_kind: ProviderKind | None = None,
        company_id: UUID | None = None,
    ) -> tuple[list[JobSource], int]: ...

    async def update(self, source: JobSource) -> JobSource: ...

    async def delete(self, source_id: UUID) -> bool: ...

    async def claim_due_sources(
        self,
        now: datetime,
        limit: int = 50,
    ) -> list[JobSource]: ...

    async def update_scan_interval_all(
        self,
        *,
        scan_interval_minutes: int,
        now: datetime,
        only_enabled: bool = False,
    ) -> int: ...

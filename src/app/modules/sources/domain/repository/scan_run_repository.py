from typing import Protocol
from uuid import UUID

from app.modules.sources.domain.entities.source_entity import ScanRun
from app.shared.domain.pagination import PageParams


class ScanRunRepository(Protocol):
    async def create(self, run: ScanRun) -> ScanRun: ...

    async def update(self, run: ScanRun) -> ScanRun: ...

    async def get_by_id(self, run_id: UUID) -> ScanRun | None: ...

    async def list_by_source(
        self,
        source_id: UUID,
        params: PageParams,
    ) -> tuple[list[ScanRun], int]: ...

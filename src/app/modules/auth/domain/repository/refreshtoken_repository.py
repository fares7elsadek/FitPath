from datetime import datetime
from typing import Protocol
from uuid import UUID

from app.modules.auth.domain.entities.refreshtoken_entity import RefreshToken


class RefreshTokenRepository(Protocol):
    async def create(self, token: RefreshToken) -> RefreshToken: ...

    async def get_by_user(
        self,
        user_id: UUID,
        token_id: UUID,
    ) -> RefreshToken | None: ...

    async def revoke_by_id(
        self,
        token_id: UUID,
        replaced_by_id: UUID | None = None,
        now: datetime | None = None,
    ) -> bool: ...

    async def revoke_family(
        self,
        family_id: UUID,
        now: datetime | None = None,
    ) -> int: ...

    async def revoke_unexpired(
        self,
        user_id: UUID,
        now: datetime | None = None,
    ) -> int: ...

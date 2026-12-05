from typing import Protocol
from uuid import UUID
from app.modules.auth.domain.entities.refreshtoken_entity import RefreshToken


class RefreshTokenRepository(Protocol):

    async def create(
        self,
        token: RefreshToken
    ) -> RefreshToken:
        pass

    async def get_by_user(
        self,
        userId: UUID,
        tokenId: UUID
    ) -> RefreshToken | None:
        pass

    async def revoke_by_id(
        self,
        tokenId: UUID
    ) -> bool:
        pass

    async def revoke_unexpired(
        self,
        user_id: UUID
    ) -> bool:
        pass
from uuid import UUID

from app.modules.auth.domain.repository.refreshtoken_repository import RefreshTokenRepository


class UserLogout:

    def __init__(
        self,
        refreshtoken_repo: RefreshTokenRepository,
    ):
        self.refreshtoken_repo = refreshtoken_repo

    async def execute(
        self,
        user_id: UUID,
    ) -> None:
        await self.refreshtoken_repo.revoke_unexpired(user_id)

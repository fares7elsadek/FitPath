from uuid import UUID

from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.domain.repository.refreshtoken_repository import (
    RefreshTokenRepository,
)
from app.shared.domain.clock import Clock, SystemClock
from app.shared.domain.exceptions import UnauthorizedException
from app.shared.domain.uow import UnitOfWork


class UserLogout:
    def __init__(
        self,
        refreshtoken_repo: RefreshTokenRepository,
        jwt_service: JwtService,
        uow: UnitOfWork,
        clock: Clock | None = None,
    ) -> None:
        self.refreshtoken_repo = refreshtoken_repo
        self.jwt_service = jwt_service
        self.uow = uow
        self.clock: Clock = clock or SystemClock()

    async def execute(
        self,
        user_id: UUID,
        refresh_token: str | None = None,
    ) -> None:
        now = self.clock.now()
        if refresh_token is not None:
            claims = self.jwt_service.verify_refresh_token(refresh_token)
            if claims.user_id != user_id:
                raise UnauthorizedException("Invalid refresh token.")
            await self.refreshtoken_repo.revoke_family(claims.family_id, now=now)
        else:
            await self.refreshtoken_repo.revoke_unexpired(user_id, now=now)
        await self.uow.commit()

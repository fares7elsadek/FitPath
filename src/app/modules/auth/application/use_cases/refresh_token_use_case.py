import logging
import math
from uuid import uuid4

from app.config import Settings
from app.modules.auth.application.dtos.refreshtoken_success_dto import (
    RefreshTokenSuccessResponse,
)
from app.modules.auth.application.helpers.hash_service import HashService
from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.domain.entities.refreshtoken_entity import RefreshToken
from app.modules.auth.domain.repository.refreshtoken_repository import (
    RefreshTokenRepository,
)
from app.modules.auth.domain.repository.user_repository import UserRepository
from app.shared.domain.clock import Clock, SystemClock
from app.shared.domain.exceptions import (
    TooManyRequestsException,
    UnauthorizedException,
)
from app.shared.domain.uow import UnitOfWork

logger = logging.getLogger(__name__)


class RefreshTokenAction:
    def __init__(
        self,
        jwt_service: JwtService,
        user_repo: UserRepository,
        refreshtoken_repo: RefreshTokenRepository,
        hash_service: HashService,
        uow: UnitOfWork,
        settings: Settings,
        clock: Clock | None = None,
    ) -> None:
        self.jwt_service = jwt_service
        self.user_repo = user_repo
        self.refreshtoken_repo = refreshtoken_repo
        self.hash_service = hash_service
        self.uow = uow
        self.settings = settings
        self.clock: Clock = clock or SystemClock()

    async def execute(self, token: str) -> RefreshTokenSuccessResponse:
        claims = self.jwt_service.verify_refresh_token(token=token)
        now = self.clock.now()

        stored = await self.refreshtoken_repo.get_by_user(
            user_id=claims.user_id,
            token_id=claims.token_id,
        )
        if stored is None or not self.hash_service.verify_token(
            token,
            stored.token_hash,
        ):
            raise UnauthorizedException("Invalid refresh token.")

        if stored.revoked_at is not None:
            logger.warning(
                "Refresh token reuse detected for user=%s family=%s token=%s; revoking family.",
                claims.user_id,
                stored.family_id,
                stored.id,
            )
            await self.refreshtoken_repo.revoke_family(stored.family_id, now=now)
            await self.uow.commit()
            raise UnauthorizedException("Refresh token has been revoked.")

        if stored.expires_at <= now:
            raise UnauthorizedException("Refresh token has expired.")

        user = await self.user_repo.get_user_by_id(user_id=claims.user_id)
        if user is None or not user.is_active:
            raise UnauthorizedException("Could not validate credentials.")

        if user.locked_until is not None and user.locked_until > now:
            remaining = math.ceil((user.locked_until - now).total_seconds())
            raise TooManyRequestsException(
                "Account is temporarily locked. Please try again later.",
                retry_after_seconds=remaining,
            )

        new_token_id = uuid4()
        access = self.jwt_service.create_access_token(
            user_id=user.id,
            username=user.username,
            email=user.email,
        )
        refresh = self.jwt_service.create_refresh_token(
            token_id=new_token_id,
            family_id=stored.family_id,
            user_id=user.id,
        )

        new_ref_token = RefreshToken(
            id=new_token_id,
            family_id=stored.family_id,
            user_id=user.id,
            token_hash=self.hash_service.hash_token(refresh.token),
            expires_at=refresh.expires_at,
            created_at=now,
        )
        await self.refreshtoken_repo.create(new_ref_token)
        await self.refreshtoken_repo.revoke_by_id(
            stored.id,
            replaced_by_id=new_token_id,
            now=now,
        )
        await self.uow.commit()

        return RefreshTokenSuccessResponse(
            access_token=access.token,
            refresh_token=refresh.token,
            access_token_exp=access.expires_at,
            refresh_token_exp=refresh.expires_at,
        )

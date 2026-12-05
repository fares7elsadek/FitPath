import math
from uuid import uuid4

from app.config import Settings
from app.modules.auth.application.dtos.current_user_response_dto import (
    CurrentUserResponse,
)
from app.modules.auth.application.dtos.login_success_dto import LoginSuccessResponse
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

_INVALID_CREDENTIALS_MSG = "Invalid email or password."


class UserLogin:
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

    async def execute(
        self,
        email: str,
        password: str,
    ) -> LoginSuccessResponse:
        normalized_email = email.strip().lower()
        user = await self.user_repo.get_user_by_email(email=normalized_email)

        if user is None or not user.is_active:
            self.hash_service.verify_dummy(password)
            raise UnauthorizedException(_INVALID_CREDENTIALS_MSG)

        now = self.clock.now()

        if user.locked_until is not None and user.locked_until > now:
            remaining = math.ceil((user.locked_until - now).total_seconds())
            raise TooManyRequestsException(
                "Account is temporarily locked. Please try again later.",
                retry_after_seconds=remaining,
            )

        verified, updated_hash = self.hash_service.verify_and_update(
            password,
            user.password_hash,
        )
        if not verified:
            new_failure_count = await self.user_repo.failed_login(user.id)
            if new_failure_count >= self.settings.login_max_failures:
                await self.user_repo.lock_user(
                    user.id,
                    self.settings.login_lockout_minutes,
                    now=now,
                )
            await self.uow.commit()
            raise UnauthorizedException(_INVALID_CREDENTIALS_MSG)

        if updated_hash is not None:
            await self.user_repo.update_password(user.id, updated_hash, now=now)

        await self.user_repo.success_login(user_id=user.id, now=now)

        family_id = uuid4()
        token_id = uuid4()

        access = self.jwt_service.create_access_token(
            user_id=user.id,
            username=user.username,
            email=user.email,
        )
        refresh = self.jwt_service.create_refresh_token(
            token_id=token_id,
            family_id=family_id,
            user_id=user.id,
        )

        ref_token = RefreshToken(
            id=token_id,
            family_id=family_id,
            user_id=user.id,
            token_hash=self.hash_service.hash_token(refresh.token),
            expires_at=refresh.expires_at,
            created_at=now,
        )
        await self.refreshtoken_repo.create(ref_token)
        await self.uow.commit()

        return LoginSuccessResponse(
            user=CurrentUserResponse.model_validate(user),
            access_token=access.token,
            refresh_token=refresh.token,
            access_token_exp=access.expires_at,
            refresh_token_exp=refresh.expires_at,
        )

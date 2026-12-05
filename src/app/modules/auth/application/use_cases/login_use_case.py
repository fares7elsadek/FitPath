from datetime import datetime, UTC, timedelta
from uuid import uuid4

from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.application.helpers.hash_service import HashService

from app.modules.auth.domain.repository.user_repository import UserRepository
from app.modules.auth.domain.repository.refreshtoken_repository import RefreshTokenRepository

from app.config import Settings

from app.modules.auth.domain.entities.refreshtoken_entity import RefreshToken

from app.shared.domain.exceptions import ForbiddenException

from app.modules.auth.application.dtos.current_user_response_dto import CurrentUserResponse
from app.modules.auth.application.dtos.login_success_dto import LoginSuccessResponse


class UserLogin:

    def __init__(
        self,
        jwt_service: JwtService,
        user_repo: UserRepository,
        refreshtoken_repo: RefreshTokenRepository,
        hash_service: HashService,
        settings: Settings
    ):
        self.jwt_service = jwt_service
        self.user_repo = user_repo
        self.refreshtoken_repo = refreshtoken_repo
        self.hash_service = hash_service
        self.settings = settings

    async def execute(
        self,
        email: str,
        password: str
    ) -> LoginSuccessResponse:

        # Get user
        user = await self.user_repo.get_user_by_email(email=email)

        if user is None:
            raise ForbiddenException(
                "Email or password are invalid."
            )

        # Check whether user is active
        if not user.is_active:
            raise ForbiddenException("User inactive.")

        now = datetime.now(UTC)

        # Check whether user is locked
        if user.locked_until is not None and user.locked_until > now:
            raise ForbiddenException("User is locked.")

        # Verify password
        if not self.hash_service.verify_hashed_text(
            password,
            user.password_hash
        ):
            await self.user_repo.failed_login(user.uid)

            if user.failed_login_count + 1 >= self.settings.login_max_failures:
                await self.user_repo.lock_user(
                    user.uid,
                    self.settings.login_lockout_minutes
                )

            raise ForbiddenException(
                "Email or password are invalid."
            )

        # Reset failed attempts
        await self.user_repo.success_login(userId=user.uid)

        # Revoke previous refresh tokens
        await self.refreshtoken_repo.revoke_unexpired(user.uid)

        # Generate refresh token ID
        token_id = uuid4()

        # Generate JWT tokens
        access_token = self.jwt_service.create_access_token(
            userId=user.uid,
            username=user.username,
            email=user.email
        )

        refresh_token = self.jwt_service.create_refresh_token(
            userId=user.uid,
            username=user.username,
            email=user.email,
            tokenId=token_id
        )

        # Hash refresh token before persistence
        ref_token = RefreshToken(
            uid=token_id,
            user_id=user.uid,
            token_hash=self.hash_service.hash_token(refresh_token),
            expires_at=now + timedelta(
                days=self.settings.refresh_token_ttl_days
            )
        )

        await self.refreshtoken_repo.create(ref_token)

        return LoginSuccessResponse(
            user=CurrentUserResponse.model_validate(user),
            access_token=access_token,
            refresh_token=refresh_token,
            access_token_exp=now + timedelta(
                minutes=self.settings.access_token_ttl_minutes
            ),
            refresh_token_exp=now + timedelta(
                days=self.settings.refresh_token_ttl_days
            )
        )
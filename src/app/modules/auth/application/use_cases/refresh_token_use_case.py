from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.application.helpers.hash_service import HashService
from app.modules.auth.domain.repository.user_repository import UserRepository
from app.modules.auth.domain.repository.refreshtoken_repository import RefreshTokenRepository
from app.config import Settings
from app.modules.auth.domain.entities.refreshtoken_entity import RefreshToken
from app.shared.domain.exceptions import ForbiddenException
from datetime import datetime, UTC, timedelta
from uuid import UUID, uuid4
from app.modules.auth.application.dtos.refreshtoken_success_dto import RefreshTokenSuccessResponse


class RefreshTokenAction:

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
        token: str,
        user_id: UUID
    ):
        # get user
        user = await self.user_repo.get_user_by_id(user_id=user_id)

        if user is None:
            raise ForbiddenException(
                "Email or password are invalid."
            )

        if not user.is_active:
            raise ForbiddenException(
                "User inactive."
            )

        if user.locked_until is not None and user.locked_until > datetime.now(UTC):
            raise ForbiddenException("User is locked.")

        tokenId = self.jwt_service.verify(token=token)

        retrieved_token = await self.refreshtoken_repo.get_by_user(userId=user.uid, tokenId=tokenId)

        if retrieved_token is None:
            raise ForbiddenException("Invalid refresh token.")

        if retrieved_token.revoked_at is not None:
            raise ForbiddenException("Token revoked.")

        now = datetime.now(UTC)

        if retrieved_token.expires_at < now:
            raise ForbiddenException("Token expired.")

        token_id = uuid4()

        refresh_token = self.jwt_service.create_refresh_token(
            userId=user.uid,
            username=user.username,
            email=user.email,
            tokenId=token_id
        )

        ref_token = RefreshToken(
            uid=token_id,
            token_hash=self.hash_service.hash_token(refresh_token),
            user_id=user.uid,
            expires_at=now + timedelta(days=self.settings.refresh_token_ttl_days),
        )

        await self.refreshtoken_repo.revoke_unexpired(user.uid)
        await self.refreshtoken_repo.create(
            ref_token
        )
        
        return RefreshTokenSuccessResponse(
            user_id=user.uid,
            email=user.email,
            refresh_token=refresh_token,
            refresh_token_exp= now + timedelta(days=self.settings.refresh_token_ttl_days)
        )




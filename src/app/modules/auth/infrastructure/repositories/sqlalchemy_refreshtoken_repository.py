from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.modules.auth.domain.entities.refreshtoken_entity import RefreshToken
from app.modules.auth.infrastructure.models.refreshtoken_model import RefreshTokenModel


class SqlAlchemyRefreshTokenRepository:

    def __init__(self, session: AsyncSession):
        self.session = session

    async def create(
        self,
        token: RefreshToken
    ) -> RefreshToken:

        new_token = RefreshTokenModel(**token.model_dump(by_alias=True))

        self.session.add(new_token)

        await self.session.flush()
        await self.session.refresh(new_token)

        return RefreshToken.model_validate(new_token)

    async def get_by_user(
        self,
        userId: UUID,
        tokenId: UUID
    ) -> RefreshToken | None:

        stmt = text("""
            SELECT *
            FROM refresh_tokens
            WHERE id = :tokenId
            AND user_id = :userId
        """)

        result = await self.session.execute(
            stmt,
            {
                "tokenId": tokenId,
                "userId": userId
            }
        )

        token = result.mappings().one_or_none()

        if token is None:
            return None

        return RefreshToken.model_validate(dict(token))

    async def revoke_by_id(
        self,
        tokenId: UUID
    ) -> bool:

        stmt = text("""
            UPDATE refresh_tokens
            SET revoked_at = CURRENT_TIMESTAMP
            WHERE id = :tokenId
            AND revoked_at IS NULL
        """)

        result = await self.session.execute(
            stmt,
            {"tokenId": tokenId}
        )

        return result.rowcount > 0

    async def revoke_unexpired(
        self,
        user_id: UUID
    ) -> bool:

        stmt = text("""
            UPDATE refresh_tokens
            SET revoked_at = CURRENT_TIMESTAMP
            WHERE user_id = :user_id
            AND expires_at >= CURRENT_TIMESTAMP
            AND revoked_at IS NULL
        """)

        result = await self.session.execute(
            stmt,
            {"user_id": user_id}
        )

        return result.rowcount > 0
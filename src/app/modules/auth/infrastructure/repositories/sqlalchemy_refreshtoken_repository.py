from datetime import UTC, datetime
from typing import Any, cast
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.auth.domain.entities.refreshtoken_entity import RefreshToken
from app.modules.auth.infrastructure.models.refreshtoken_model import RefreshTokenModel


class SqlAlchemyRefreshTokenRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(self, token: RefreshToken) -> RefreshToken:
        new_token = RefreshTokenModel(**token.model_dump())
        self.session.add(new_token)
        await self.session.flush()
        await self.session.refresh(new_token)
        return RefreshToken.model_validate(new_token)

    async def get_by_user(
        self,
        user_id: UUID,
        token_id: UUID,
    ) -> RefreshToken | None:
        stmt = select(RefreshTokenModel).where(
            RefreshTokenModel.id == token_id,
            RefreshTokenModel.user_id == user_id,
        )
        model = await self.session.scalar(stmt)
        return RefreshToken.model_validate(model) if model is not None else None

    async def revoke_by_id(
        self,
        token_id: UUID,
        replaced_by_id: UUID | None = None,
        now: datetime | None = None,
    ) -> bool:
        current = now or datetime.now(UTC)
        values: dict[str, Any] = {"revoked_at": current}
        if replaced_by_id is not None:
            values["replaced_by_id"] = replaced_by_id

        stmt = (
            update(RefreshTokenModel)
            .where(
                RefreshTokenModel.id == token_id,
                RefreshTokenModel.revoked_at.is_(None),
            )
            .values(**values)
        )
        result = cast(CursorResult[Any], await self.session.execute(stmt))
        return (result.rowcount or 0) > 0

    async def revoke_family(
        self,
        family_id: UUID,
        now: datetime | None = None,
    ) -> int:
        current = now or datetime.now(UTC)
        stmt = (
            update(RefreshTokenModel)
            .where(
                RefreshTokenModel.family_id == family_id,
                RefreshTokenModel.revoked_at.is_(None),
            )
            .values(revoked_at=current)
        )
        result = cast(CursorResult[Any], await self.session.execute(stmt))
        return int(result.rowcount or 0)

    async def revoke_unexpired(
        self,
        user_id: UUID,
        now: datetime | None = None,
    ) -> int:
        current = now or datetime.now(UTC)
        stmt = (
            update(RefreshTokenModel)
            .where(
                RefreshTokenModel.user_id == user_id,
                RefreshTokenModel.expires_at >= current,
                RefreshTokenModel.revoked_at.is_(None),
            )
            .values(revoked_at=current)
        )
        result = cast(CursorResult[Any], await self.session.execute(stmt))
        return int(result.rowcount or 0)

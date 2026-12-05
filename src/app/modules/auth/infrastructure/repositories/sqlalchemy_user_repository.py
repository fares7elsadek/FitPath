from datetime import UTC, datetime, timedelta
from typing import Any, cast
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.auth.domain.entities.user_entity import User
from app.modules.auth.infrastructure.models.user_model import UserModel
from app.shared.domain.exceptions import NotFoundException


class SqlAlchemyUserRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(self, user: User) -> User:
        new_user = UserModel(**user.model_dump())
        self.session.add(new_user)
        await self.session.flush()
        await self.session.refresh(new_user)
        return User.model_validate(new_user)

    async def get_user_by_id(self, user_id: UUID) -> User | None:
        stmt = select(UserModel).where(UserModel.id == user_id)
        model = await self.session.scalar(stmt)
        return User.model_validate(model) if model is not None else None

    async def get_user_by_email(self, email: str) -> User | None:
        normalized = email.strip().lower()
        stmt = select(UserModel).where(UserModel.email == normalized)
        model = await self.session.scalar(stmt)
        return User.model_validate(model) if model is not None else None

    async def get_user_by_username(self, username: str) -> User | None:
        stmt = select(UserModel).where(UserModel.username == username)
        model = await self.session.scalar(stmt)
        return User.model_validate(model) if model is not None else None

    async def is_user_active(self, user_id: UUID) -> bool:
        stmt = select(UserModel.is_active).where(UserModel.id == user_id)
        active = await self.session.scalar(stmt)
        if active is None:
            raise NotFoundException("user", user_id)
        return bool(active)

    async def is_user_locked(
        self,
        user_id: UUID,
        now: datetime | None = None,
    ) -> bool:
        stmt = select(UserModel.locked_until).where(UserModel.id == user_id)
        locked_until = await self.session.scalar(stmt)
        if locked_until is None:
            return False
        current = now or datetime.now(UTC)
        return locked_until > current

    async def success_login(
        self,
        user_id: UUID,
        now: datetime | None = None,
    ) -> bool:
        current = now or datetime.now(UTC)
        stmt = (
            update(UserModel)
            .where(UserModel.id == user_id)
            .values(
                last_login_at=current,
                failed_login_count=0,
                locked_until=None,
                updated_at=current,
            )
        )
        result = cast(CursorResult[Any], await self.session.execute(stmt))
        return (result.rowcount or 0) > 0

    async def failed_login(self, user_id: UUID) -> int:
        current = datetime.now(UTC)
        stmt = (
            update(UserModel)
            .where(UserModel.id == user_id)
            .values(
                failed_login_count=UserModel.failed_login_count + 1,
                updated_at=current,
            )
            .returning(UserModel.failed_login_count)
        )
        new_count = await self.session.scalar(stmt)
        if new_count is None:
            raise NotFoundException("user", user_id)
        return int(new_count)

    async def lock_user(
        self,
        user_id: UUID,
        lock_in_minutes: int,
        now: datetime | None = None,
    ) -> bool:
        current = now or datetime.now(UTC)
        locked_until = current + timedelta(minutes=lock_in_minutes)
        stmt = (
            update(UserModel)
            .where(UserModel.id == user_id)
            .values(
                failed_login_count=0,
                locked_until=locked_until,
                updated_at=current,
            )
        )
        result = cast(CursorResult[Any], await self.session.execute(stmt))
        return (result.rowcount or 0) > 0

    async def update_password(
        self,
        user_id: UUID,
        password_hash: str,
        now: datetime | None = None,
        reset_lockout: bool = False,
    ) -> bool:
        current = now or datetime.now(UTC)
        values: dict[str, Any] = {
            "password_hash": password_hash,
            "password_changed_at": current,
            "updated_at": current,
        }
        if reset_lockout:
            values["failed_login_count"] = 0
            values["locked_until"] = None

        stmt = update(UserModel).where(UserModel.id == user_id).values(**values)
        result = cast(CursorResult[Any], await self.session.execute(stmt))
        return (result.rowcount or 0) > 0

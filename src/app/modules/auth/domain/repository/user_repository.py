from datetime import datetime
from typing import Protocol
from uuid import UUID

from app.modules.auth.domain.entities.user_entity import User


class UserRepository(Protocol):
    async def create(self, user: User) -> User: ...

    async def get_user_by_id(self, user_id: UUID) -> User | None: ...

    async def get_user_by_email(self, email: str) -> User | None: ...

    async def get_user_by_username(self, username: str) -> User | None: ...

    async def is_user_active(self, user_id: UUID) -> bool: ...

    async def is_user_locked(
        self,
        user_id: UUID,
        now: datetime | None = None,
    ) -> bool: ...

    async def success_login(
        self,
        user_id: UUID,
        now: datetime | None = None,
    ) -> bool: ...

    async def failed_login(self, user_id: UUID) -> int: ...

    async def lock_user(
        self,
        user_id: UUID,
        lock_in_minutes: int,
        now: datetime | None = None,
    ) -> bool: ...

    async def update_password(
        self,
        user_id: UUID,
        password_hash: str,
        now: datetime | None = None,
        reset_lockout: bool = False,
    ) -> bool: ...

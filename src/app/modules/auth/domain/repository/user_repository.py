from typing import Protocol
from uuid import UUID

from app.modules.auth.domain.entities.user_entity import User


class UserRepository(Protocol):

    async def create(
        self,
        user: User
    ) -> User:
        pass

    async def get_user_by_id(
        self,
        user_id: UUID
    ) -> User | None:
        pass

    async def get_user_by_email(
        self,
        email: str
    ) -> User:
        pass

    async def get_user_by_username(
        self,
        username: str
    ) -> User:
        pass

    async def is_user_active(
        self,
        userId: UUID
    ) -> bool:
        pass

    async def is_user_locked(
        self,
        userId: UUID
    ) -> bool:
        pass

    async def success_login(
        self,
        userId: UUID
    ) -> bool:
        pass

    async def failed_login(
        self,
        userId: UUID
    ) -> bool:
        pass

    async def lock_user(
        self,
        user_id: UUID,
        lock_in_minutes: int
    ) -> bool:
        pass
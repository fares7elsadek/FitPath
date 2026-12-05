from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.modules.auth.domain.entities.user_entity import User
from app.modules.auth.infrastructure.models.user_model import UserModel

from app.shared.domain.exceptions import NotFoundException


class SqlAlchemyUserRepository:

    def __init__(self, session: AsyncSession):
        self.session = session

    async def create(
        self,
        user: User
    ) -> User:

        new_user = UserModel(**user.model_dump(by_alias=True))

        self.session.add(new_user)

        await self.session.flush()
        await self.session.refresh(new_user)

        return User.model_validate(new_user)

    async def get_user_by_id(
        self,
        user_id: UUID
    ) -> User | None:

        stmt = text(
            "SELECT * FROM users WHERE id = :userId"
        )

        result = await self.session.execute(
            stmt,
            {"userId": user_id}
        )

        user = result.mappings().one_or_none()

        if user is None:
            return None

        return User.model_validate(dict(user))

    async def get_user_by_email(
        self,
        email: str
    ) -> User | None:

        stmt = text(
            "SELECT * FROM users WHERE email = :email"
        )

        result = await self.session.execute(
            stmt,
            {"email": email}
        )

        user = result.mappings().one_or_none()

        if user is None:
            return None

        return User.model_validate(dict(user))

    async def get_user_by_username(
        self,
        username: str
    ) -> User | None:

        stmt = text(
            "SELECT * FROM users WHERE username = :username"
        )

        result = await self.session.execute(
            stmt,
            {"username": username}
        )

        user = result.mappings().one_or_none()

        if user is None:
            return None

        return User.model_validate(dict(user))

    async def is_user_active(
        self,
        userId: UUID
    ) -> bool:

        stmt = text(
            "SELECT is_active FROM users WHERE id = :userId"
        )

        result = await self.session.execute(
            stmt,
            {"userId": userId}
        )

        active = result.scalar_one_or_none()

        if active is None:
            raise NotFoundException("user", userId)

        return active

    async def is_user_locked(
        self,
        userId: UUID
    ) -> bool:

        stmt = text(
            "SELECT locked_until FROM users WHERE id = :userId"
        )

        result = await self.session.execute(
            stmt,
            {"userId": userId}
        )

        locked_until = result.scalar_one_or_none()

        if locked_until is None:
            # A user can exist without being locked.
            # Check existence separately if necessary.
            return False

        return locked_until is not None

    async def success_login(
        self,
        userId: UUID
    ) -> bool:

        stmt = text("""
            UPDATE users
            SET
                last_login_at = CURRENT_TIMESTAMP,
                failed_login_count = 0,
                locked_until = NULL
            WHERE id = :userId
        """)

        result = await self.session.execute(
            stmt,
            {"userId": userId}
        )

        return result.rowcount > 0

    async def failed_login(
        self,
        userId: UUID
    ) -> bool:

        stmt = text("""
            UPDATE users
            SET failed_login_count = failed_login_count + 1
            WHERE id = :userId
        """)

        result = await self.session.execute(
            stmt,
            {"userId": userId}
        )

        return result.rowcount > 0

    async def lock_user(
        self,
        user_id: UUID,
        lock_in_minutes: int
    ) -> bool:

        stmt = text("""
            UPDATE users
            SET
                failed_login_count = 0,
                locked_until = NOW() + (:minutes * INTERVAL '1 minute')
            WHERE id = :user_id
        """)

        result = await self.session.execute(
            stmt,
            {
                "user_id": user_id,
                "minutes": lock_in_minutes
            }
        )

        return result.rowcount > 0
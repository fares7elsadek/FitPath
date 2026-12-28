from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import pytest

from app.config import Settings
from app.modules.auth.application.helpers.hash_service import HashService
from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.domain.entities.refreshtoken_entity import RefreshToken
from app.modules.auth.domain.entities.user_entity import User
from app.shared.domain.exceptions import NotFoundException

TEST_JWT_SECRET = "0123456789abcdef0123456789abcdef"
TEST_ENCRYPTION_KEY = "fedcba9876543210fedcba9876543210"


class FakeClock:
    def __init__(self, initial: datetime | None = None) -> None:
        self._now = initial or datetime(2026, 12, 5, 12, 0, 0, tzinfo=UTC)

    def now(self) -> datetime:
        return self._now

    def advance(
        self,
        *,
        seconds: int = 0,
        minutes: int = 0,
        hours: int = 0,
        days: int = 0,
    ) -> datetime:
        self._now = self._now + timedelta(
            seconds=seconds,
            minutes=minutes,
            hours=hours,
            days=days,
        )
        return self._now


class FakeUnitOfWork:
    def __init__(self) -> None:
        self.commits = 0
        self.rollbacks = 0

    async def commit(self) -> None:
        self.commits += 1

    async def rollback(self) -> None:
        self.rollbacks += 1


class FakeUserRepository:
    def __init__(self, users: list[User] | None = None) -> None:
        self._users: dict[UUID, User] = {u.id: u.model_copy(deep=True) for u in (users or [])}

    async def create(self, user: User) -> User:
        stored = user.model_copy(deep=True)
        self._users[stored.id] = stored
        return stored.model_copy(deep=True)

    async def get_user_by_id(self, user_id: UUID) -> User | None:
        u = self._users.get(user_id)
        return u.model_copy(deep=True) if u is not None else None

    async def get_user_by_email(self, email: str) -> User | None:
        target = email.strip().lower()
        for u in self._users.values():
            if u.email.lower() == target:
                return u.model_copy(deep=True)
        return None

    async def get_user_by_username(self, username: str) -> User | None:
        for u in self._users.values():
            if u.username == username:
                return u.model_copy(deep=True)
        return None

    async def is_user_active(self, user_id: UUID) -> bool:
        u = self._users.get(user_id)
        if u is None:
            raise NotFoundException("user", user_id)
        return u.is_active

    async def is_user_locked(
        self,
        user_id: UUID,
        now: datetime | None = None,
    ) -> bool:
        u = self._users.get(user_id)
        if u is None or u.locked_until is None:
            return False
        current = now or datetime.now(UTC)
        return u.locked_until > current

    async def success_login(
        self,
        user_id: UUID,
        now: datetime | None = None,
    ) -> bool:
        u = self._users.get(user_id)
        if u is None:
            return False
        current = now or datetime.now(UTC)
        u.last_login_at = current
        u.failed_login_count = 0
        u.locked_until = None
        u.updated_at = current
        return True

    async def failed_login(self, user_id: UUID) -> int:
        u = self._users.get(user_id)
        if u is None:
            raise NotFoundException("user", user_id)
        u.failed_login_count += 1
        return u.failed_login_count

    async def lock_user(
        self,
        user_id: UUID,
        lock_in_minutes: int,
        now: datetime | None = None,
    ) -> bool:
        u = self._users.get(user_id)
        if u is None:
            return False
        current = now or datetime.now(UTC)
        u.failed_login_count = 0
        u.locked_until = current + timedelta(minutes=lock_in_minutes)
        u.updated_at = current
        return True

    async def update_password(
        self,
        user_id: UUID,
        password_hash: str,
        now: datetime | None = None,
        reset_lockout: bool = False,
    ) -> bool:
        u = self._users.get(user_id)
        if u is None:
            return False
        current = now or datetime.now(UTC)
        u.password_hash = password_hash
        u.password_changed_at = current
        u.updated_at = current
        if reset_lockout:
            u.failed_login_count = 0
            u.locked_until = None
        return True


class FakeRefreshTokenRepository:
    def __init__(self) -> None:
        self._tokens: dict[UUID, RefreshToken] = {}

    @property
    def all_tokens(self) -> list[RefreshToken]:
        return [t.model_copy(deep=True) for t in self._tokens.values()]

    async def create(self, token: RefreshToken) -> RefreshToken:
        stored = token.model_copy(deep=True)
        self._tokens[stored.id] = stored
        return stored.model_copy(deep=True)

    async def get_by_user(
        self,
        user_id: UUID,
        token_id: UUID,
    ) -> RefreshToken | None:
        token = self._tokens.get(token_id)
        if token is None or token.user_id != user_id:
            return None
        return token.model_copy(deep=True)

    async def revoke_by_id(
        self,
        token_id: UUID,
        replaced_by_id: UUID | None = None,
        now: datetime | None = None,
    ) -> bool:
        token = self._tokens.get(token_id)
        if token is None or token.revoked_at is not None:
            return False
        token.revoked_at = now or datetime.now(UTC)
        if replaced_by_id is not None:
            token.replaced_by_id = replaced_by_id
        return True

    async def revoke_family(
        self,
        family_id: UUID,
        now: datetime | None = None,
    ) -> int:
        current = now or datetime.now(UTC)
        count = 0
        for token in self._tokens.values():
            if token.family_id == family_id and token.revoked_at is None:
                token.revoked_at = current
                count += 1
        return count

    async def revoke_unexpired(
        self,
        user_id: UUID,
        now: datetime | None = None,
    ) -> int:
        current = now or datetime.now(UTC)
        count = 0
        for token in self._tokens.values():
            if (
                token.user_id == user_id
                and token.expires_at >= current
                and token.revoked_at is None
            ):
                token.revoked_at = current
                count += 1
        return count


def make_test_settings(**overrides: Any) -> Settings:
    defaults: dict[str, Any] = {
        "app_env": "test",
        "db_user": "admin",
        "db_password": "password",
        "db_host": "localhost",
        "db_port": 5433,
        "db_name": "fitpath_test",
        "db_ssl": None,
        "test_database_url": "postgresql+asyncpg://admin:password@localhost:5433/fitpath_test",
        "db_echo": False,
        "jwt_secret": TEST_JWT_SECRET,
        "encryption_key": TEST_ENCRYPTION_KEY,
        "jwt_algorithm": "HS256",
        "access_token_ttl_minutes": 15,
        "refresh_token_ttl_days": 14,
        "login_max_failures": 5,
        "login_lockout_minutes": 15,
        "seed_user_email": "admin@example.com",
        "seed_user_password": "StrongSeedPassword123!",
        "seed_user_username": "admin",
        "seed_user_firstname": "Admin",
        "seed_user_lastname": "User",
        "cors_origins": ["http://localhost:3000"],
        "log_level": "WARNING",
        "log_json": False,
        "app_name": "fitpath-test",
        "app_version": "0.1.0-test",
    }
    defaults.update(overrides)
    return Settings(_env_file=None, **defaults)  # type: ignore[call-arg]


@pytest.fixture
def test_settings() -> Settings:
    return make_test_settings()


@pytest.fixture
def fake_clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def hash_service() -> HashService:
    return HashService()


@pytest.fixture
def jwt_service(test_settings: Settings, fake_clock: FakeClock) -> JwtService:
    return JwtService(settings=test_settings, clock=fake_clock)


@pytest.fixture
def fake_uow() -> FakeUnitOfWork:
    return FakeUnitOfWork()


@pytest.fixture
def sample_password() -> str:
    return "CorrectHorseBatteryStaple!"


@pytest.fixture
def sample_user(hash_service: HashService, sample_password: str, fake_clock: FakeClock) -> User:
    now = fake_clock.now()
    return User(
        firstname="Fares",
        lastname="Elsadek",
        email="fares@example.com",
        username="fares_dev",
        password_hash=hash_service.get_text_hash(sample_password),
        is_active=True,
        created_at=now,
        updated_at=now,
    )

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.auth.application.helpers.hash_service import HashService
from app.modules.auth.domain.entities.user_entity import User
from app.modules.auth.infrastructure.repositories.sqlalchemy_user_repository import (
    SqlAlchemyUserRepository,
)

pytestmark = pytest.mark.integration


async def test_user_repository_crud_and_case_insensitive_email(
    db_session: AsyncSession,
    hash_service: HashService,
) -> None:
    repo = SqlAlchemyUserRepository(db_session)
    user = User(
        firstname="Fares",
        lastname="Elsadek",
        email="Fares.Test@Example.com",
        username="fares_pg",
        password_hash=hash_service.get_text_hash("StrongPassword123!"),
    )

    created = await repo.create(user)
    assert created.email == "fares.test@example.com"

    by_id = await repo.get_user_by_id(created.id)
    assert by_id is not None and by_id.id == created.id

    # CITEXT lookup works regardless of casing
    by_email = await repo.get_user_by_email("FARES.TEST@EXAMPLE.COM")
    assert by_email is not None and by_email.id == created.id

    by_username = await repo.get_user_by_username("fares_pg")
    assert by_username is not None and by_username.id == created.id


async def test_user_repository_enforces_unique_email_case_insensitively(
    db_session: AsyncSession,
    hash_service: HashService,
) -> None:
    repo = SqlAlchemyUserRepository(db_session)
    pw_hash = hash_service.get_text_hash("StrongPassword123!")

    await repo.create(
        User(
            firstname="One",
            lastname="User",
            email="dup@example.com",
            username="dup_user_1",
            password_hash=pw_hash,
        )
    )

    with pytest.raises(IntegrityError):
        await repo.create(
            User(
                firstname="Two",
                lastname="User",
                email="DUP@example.com",
                username="dup_user_2",
                password_hash=pw_hash,
            )
        )


async def test_user_repository_lockout_lifecycle_and_expiry(
    db_session: AsyncSession,
    hash_service: HashService,
) -> None:
    repo = SqlAlchemyUserRepository(db_session)
    now = datetime(2026, 12, 5, 12, 0, 0, tzinfo=UTC)
    created = await repo.create(
        User(
            firstname="Fares",
            lastname="Elsadek",
            email="locktest@example.com",
            username="lock_user",
            password_hash=hash_service.get_text_hash("StrongPassword123!"),
            created_at=now,
            updated_at=now,
        )
    )

    assert await repo.failed_login(created.id) == 1
    assert await repo.failed_login(created.id) == 2
    assert await repo.is_user_locked(created.id, now=now) is False

    assert await repo.lock_user(created.id, lock_in_minutes=15, now=now) is True
    assert await repo.is_user_locked(created.id, now=now + timedelta(minutes=14)) is True
    # Must be False once lockout window has passed (regression for Bug 5)
    assert await repo.is_user_locked(created.id, now=now + timedelta(minutes=16)) is False

    assert await repo.success_login(created.id, now=now + timedelta(minutes=20)) is True
    refreshed = await repo.get_user_by_id(created.id)
    assert refreshed is not None
    assert refreshed.locked_until is None
    assert refreshed.failed_login_count == 0
    assert refreshed.last_login_at == now + timedelta(minutes=20)

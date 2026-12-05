from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.cli import seed_user_in_session
from app.modules.auth.application.helpers.hash_service import HashService
from app.modules.auth.domain.entities.refreshtoken_entity import RefreshToken
from app.modules.auth.infrastructure.repositories.sqlalchemy_refreshtoken_repository import (
    SqlAlchemyRefreshTokenRepository,
)
from app.modules.auth.infrastructure.repositories.sqlalchemy_user_repository import (
    SqlAlchemyUserRepository,
)
from tests.conftest import make_test_settings

pytestmark = pytest.mark.integration


async def test_seed_user_idempotent_and_reset_password(
    db_session: AsyncSession,
    hash_service: HashService,
) -> None:
    settings_v1 = make_test_settings(
        seed_user_email="seed_admin@example.com",
        seed_user_password="InitialPassword123!",
        seed_user_username="seed_admin",
    )

    # First run creates user
    assert await seed_user_in_session(db_session, settings_v1) == "created"
    user_repo = SqlAlchemyUserRepository(db_session)
    token_repo = SqlAlchemyRefreshTokenRepository(db_session)

    user = await user_repo.get_user_by_email("seed_admin@example.com")
    assert user is not None
    assert hash_service.verify_hashed_text("InitialPassword123!", user.password_hash)

    # Add an active refresh token
    token = await token_repo.create(
        RefreshToken(
            user_id=user.id,
            token_hash=hash_service.hash_token("active-session-token"),
            expires_at=datetime.now(UTC) + timedelta(days=7),
        )
    )

    # Second run without --reset-password leaves existing password untouched
    settings_v2 = make_test_settings(
        seed_user_email="seed_admin@example.com",
        seed_user_password="NewPassword456!",
        seed_user_username="seed_admin",
    )
    assert await seed_user_in_session(db_session, settings_v2, reset_password=False) == "unchanged"
    same_user = await user_repo.get_user_by_id(user.id)
    assert same_user is not None
    assert hash_service.verify_hashed_text("InitialPassword123!", same_user.password_hash)

    # Run with --reset-password updates hash AND revokes active sessions
    assert (
        await seed_user_in_session(db_session, settings_v2, reset_password=True) == "password_reset"
    )
    updated_user = await user_repo.get_user_by_id(user.id)
    assert updated_user is not None
    assert hash_service.verify_hashed_text("NewPassword456!", updated_user.password_hash)

    revoked_token = await token_repo.get_by_user(user.id, token.id)
    assert revoked_token is not None and revoked_token.revoked_at is not None

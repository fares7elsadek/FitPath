from uuid import uuid4

import pytest

from app.config import Settings
from app.modules.auth.application.helpers.hash_service import HashService
from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.application.use_cases.login_use_case import UserLogin
from app.modules.auth.application.use_cases.logout_use_case import UserLogout
from app.modules.auth.domain.entities.user_entity import User
from app.shared.domain.exceptions import UnauthorizedException
from tests.conftest import (
    FakeClock,
    FakeRefreshTokenRepository,
    FakeUnitOfWork,
    FakeUserRepository,
)


async def test_logout_with_refresh_token_revokes_only_that_family(
    sample_user: User,
    sample_password: str,
    jwt_service: JwtService,
    hash_service: HashService,
    fake_uow: FakeUnitOfWork,
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    user_repo = FakeUserRepository([sample_user])
    token_repo = FakeRefreshTokenRepository()
    login_uc = UserLogin(
        jwt_service, user_repo, token_repo, hash_service, fake_uow, test_settings, fake_clock
    )
    session_a = await login_uc.execute(sample_user.email, sample_password)
    session_b = await login_uc.execute(sample_user.email, sample_password)

    logout_uc = UserLogout(token_repo, jwt_service, fake_uow, fake_clock)
    await logout_uc.execute(user_id=sample_user.id, refresh_token=session_a.refresh_token)

    claims_a = jwt_service.verify_refresh_token(session_a.refresh_token)
    claims_b = jwt_service.verify_refresh_token(session_b.refresh_token)
    row_a = await token_repo.get_by_user(sample_user.id, claims_a.token_id)
    row_b = await token_repo.get_by_user(sample_user.id, claims_b.token_id)
    assert row_a is not None and row_a.revoked_at is not None
    assert row_b is not None and row_b.revoked_at is None


async def test_logout_without_refresh_token_revokes_all_user_sessions(
    sample_user: User,
    sample_password: str,
    jwt_service: JwtService,
    hash_service: HashService,
    fake_uow: FakeUnitOfWork,
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    user_repo = FakeUserRepository([sample_user])
    token_repo = FakeRefreshTokenRepository()
    login_uc = UserLogin(
        jwt_service, user_repo, token_repo, hash_service, fake_uow, test_settings, fake_clock
    )
    await login_uc.execute(sample_user.email, sample_password)
    await login_uc.execute(sample_user.email, sample_password)

    logout_uc = UserLogout(token_repo, jwt_service, fake_uow, fake_clock)
    await logout_uc.execute(user_id=sample_user.id)

    assert all(t.revoked_at is not None for t in token_repo.all_tokens)


async def test_logout_rejects_refresh_token_belonging_to_different_user(
    sample_user: User,
    sample_password: str,
    jwt_service: JwtService,
    hash_service: HashService,
    fake_uow: FakeUnitOfWork,
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    user_repo = FakeUserRepository([sample_user])
    token_repo = FakeRefreshTokenRepository()
    login_uc = UserLogin(
        jwt_service, user_repo, token_repo, hash_service, fake_uow, test_settings, fake_clock
    )
    session = await login_uc.execute(sample_user.email, sample_password)

    logout_uc = UserLogout(token_repo, jwt_service, fake_uow, fake_clock)
    with pytest.raises(UnauthorizedException):
        await logout_uc.execute(user_id=uuid4(), refresh_token=session.refresh_token)

from datetime import timedelta

import pytest

from app.config import Settings
from app.modules.auth.application.helpers.hash_service import HashService
from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.application.use_cases.login_use_case import UserLogin
from app.modules.auth.domain.entities.user_entity import User
from app.shared.domain.exceptions import (
    TooManyRequestsException,
    UnauthorizedException,
)
from tests.conftest import (
    FakeClock,
    FakeRefreshTokenRepository,
    FakeUnitOfWork,
    FakeUserRepository,
)


def _make_usecase(
    users: list[User],
    jwt_service: JwtService,
    hash_service: HashService,
    uow: FakeUnitOfWork,
    settings: Settings,
    clock: FakeClock,
) -> tuple[UserLogin, FakeUserRepository, FakeRefreshTokenRepository]:
    user_repo = FakeUserRepository(users)
    token_repo = FakeRefreshTokenRepository()
    uc = UserLogin(
        jwt_service=jwt_service,
        user_repo=user_repo,
        refreshtoken_repo=token_repo,
        hash_service=hash_service,
        uow=uow,
        settings=settings,
        clock=clock,
    )
    return uc, user_repo, token_repo


async def test_login_success_persists_hashed_token_and_resets_failures(
    sample_user: User,
    sample_password: str,
    jwt_service: JwtService,
    hash_service: HashService,
    fake_uow: FakeUnitOfWork,
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    sample_user.failed_login_count = 3
    uc, user_repo, token_repo = _make_usecase(
        [sample_user], jwt_service, hash_service, fake_uow, test_settings, fake_clock
    )

    result = await uc.execute(email="  FARES@Example.COM ", password=sample_password)

    assert result.user.id == sample_user.id
    assert result.access_token
    assert result.refresh_token
    assert fake_uow.commits == 1

    updated = await user_repo.get_user_by_id(sample_user.id)
    assert updated is not None
    assert updated.failed_login_count == 0
    assert updated.last_login_at == fake_clock.now()

    assert len(token_repo.all_tokens) == 1
    stored = token_repo.all_tokens[0]
    assert stored.token_hash == hash_service.hash_token(result.refresh_token)
    assert stored.token_hash != result.refresh_token


async def test_login_unknown_email_raises_401_uniform_message(
    jwt_service: JwtService,
    hash_service: HashService,
    fake_uow: FakeUnitOfWork,
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    uc, _, _ = _make_usecase([], jwt_service, hash_service, fake_uow, test_settings, fake_clock)

    with pytest.raises(UnauthorizedException) as exc_info:
        await uc.execute(email="missing@example.com", password="any-password")

    assert exc_info.value.status_code == 401
    assert exc_info.value.message == "Invalid email or password."


async def test_login_inactive_user_raises_401_uniform_message(
    sample_user: User,
    sample_password: str,
    jwt_service: JwtService,
    hash_service: HashService,
    fake_uow: FakeUnitOfWork,
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    sample_user.is_active = False
    uc, _, _ = _make_usecase(
        [sample_user], jwt_service, hash_service, fake_uow, test_settings, fake_clock
    )

    with pytest.raises(UnauthorizedException) as exc_info:
        await uc.execute(email=sample_user.email, password=sample_password)

    assert exc_info.value.message == "Invalid email or password."


async def test_failed_login_commits_increment_and_locks_at_threshold(
    sample_user: User,
    sample_password: str,
    jwt_service: JwtService,
    hash_service: HashService,
    fake_uow: FakeUnitOfWork,
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    uc, user_repo, _ = _make_usecase(
        [sample_user], jwt_service, hash_service, fake_uow, test_settings, fake_clock
    )

    # Attempts 1..4 increment failed_login_count and commit each time
    for attempt in range(1, test_settings.login_max_failures):
        with pytest.raises(UnauthorizedException):
            await uc.execute(email=sample_user.email, password="wrong-password")
        stored = await user_repo.get_user_by_id(sample_user.id)
        assert stored is not None
        assert stored.failed_login_count == attempt
        assert stored.locked_until is None

    assert fake_uow.commits == test_settings.login_max_failures - 1

    # 5th failed attempt locks the account and commits
    with pytest.raises(UnauthorizedException):
        await uc.execute(email=sample_user.email, password="wrong-password")
    assert fake_uow.commits == test_settings.login_max_failures

    stored = await user_repo.get_user_by_id(sample_user.id)
    assert stored is not None
    assert stored.locked_until == fake_clock.now() + timedelta(
        minutes=test_settings.login_lockout_minutes
    )

    # Even the CORRECT password is rejected while locked
    with pytest.raises(TooManyRequestsException) as exc_info:
        await uc.execute(email=sample_user.email, password=sample_password)
    assert exc_info.value.status_code == 429
    assert exc_info.value.headers is not None
    assert "Retry-After" in exc_info.value.headers

    # After lockout expires, login succeeds and clears lock
    fake_clock.advance(minutes=test_settings.login_lockout_minutes)
    result = await uc.execute(email=sample_user.email, password=sample_password)
    assert result.access_token
    unlocked = await user_repo.get_user_by_id(sample_user.id)
    assert unlocked is not None
    assert unlocked.locked_until is None

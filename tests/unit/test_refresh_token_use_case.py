from datetime import timedelta
from uuid import uuid4

import pytest

from app.config import Settings
from app.modules.auth.application.helpers.hash_service import HashService
from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.application.use_cases.login_use_case import UserLogin
from app.modules.auth.application.use_cases.refresh_token_use_case import (
    RefreshTokenAction,
)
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


async def _login_and_build_refresh_uc(
    sample_user: User,
    sample_password: str,
    jwt_service: JwtService,
    hash_service: HashService,
    uow: FakeUnitOfWork,
    settings: Settings,
    clock: FakeClock,
) -> tuple[str, RefreshTokenAction, FakeUserRepository, FakeRefreshTokenRepository]:
    user_repo = FakeUserRepository([sample_user])
    token_repo = FakeRefreshTokenRepository()
    login_uc = UserLogin(jwt_service, user_repo, token_repo, hash_service, uow, settings, clock)
    login_res = await login_uc.execute(sample_user.email, sample_password)
    refresh_uc = RefreshTokenAction(
        jwt_service, user_repo, token_repo, hash_service, uow, settings, clock
    )
    return login_res.refresh_token, refresh_uc, user_repo, token_repo


async def test_refresh_rotates_token_and_mints_new_access_token(
    sample_user: User,
    sample_password: str,
    jwt_service: JwtService,
    hash_service: HashService,
    fake_uow: FakeUnitOfWork,
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    initial_refresh, refresh_uc, _, token_repo = await _login_and_build_refresh_uc(
        sample_user, sample_password, jwt_service, hash_service, fake_uow, test_settings, fake_clock
    )

    fake_clock.advance(minutes=5)
    refreshed = await refresh_uc.execute(token=initial_refresh)

    assert refreshed.access_token
    assert refreshed.refresh_token != initial_refresh

    claims = jwt_service.verify_access_token(refreshed.access_token)
    assert claims.user_id == sample_user.id

    tokens = token_repo.all_tokens
    assert len(tokens) == 2
    old_claims = jwt_service.verify_refresh_token(initial_refresh)
    new_claims = jwt_service.verify_refresh_token(refreshed.refresh_token)
    assert old_claims.family_id == new_claims.family_id

    old_row = await token_repo.get_by_user(sample_user.id, old_claims.token_id)
    assert old_row is not None
    assert old_row.revoked_at is not None
    assert old_row.replaced_by_id == new_claims.token_id


async def test_refresh_token_reuse_revokes_entire_family(
    sample_user: User,
    sample_password: str,
    jwt_service: JwtService,
    hash_service: HashService,
    fake_uow: FakeUnitOfWork,
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    token_1, refresh_uc, _, _ = await _login_and_build_refresh_uc(
        sample_user, sample_password, jwt_service, hash_service, fake_uow, test_settings, fake_clock
    )

    # Legitimate rotation: token_1 -> token_2
    res_2 = await refresh_uc.execute(token=token_1)
    token_2 = res_2.refresh_token
    commits_before_reuse = fake_uow.commits

    # Attacker replays already-rotated token_1 -> must revoke family and COMMIT
    with pytest.raises(UnauthorizedException, match="revoked"):
        await refresh_uc.execute(token=token_1)
    assert fake_uow.commits == commits_before_reuse + 1

    # Now even legitimate token_2 in that family is revoked
    with pytest.raises(UnauthorizedException, match="revoked"):
        await refresh_uc.execute(token=token_2)


async def test_refresh_rejects_hash_mismatch(
    sample_user: User,
    sample_password: str,
    jwt_service: JwtService,
    hash_service: HashService,
    fake_uow: FakeUnitOfWork,
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    token_1, refresh_uc, _, token_repo = await _login_and_build_refresh_uc(
        sample_user, sample_password, jwt_service, hash_service, fake_uow, test_settings, fake_clock
    )
    # Tamper stored hash in repo so hash verification must fail
    claims = jwt_service.verify_refresh_token(token_1)
    token_repo._tokens[claims.token_id].token_hash = "0" * 64

    with pytest.raises(UnauthorizedException, match="Invalid refresh token"):
        await refresh_uc.execute(token=token_1)


async def test_refresh_rejects_expired_token(
    sample_user: User,
    sample_password: str,
    jwt_service: JwtService,
    hash_service: HashService,
    fake_uow: FakeUnitOfWork,
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    token_1, refresh_uc, _, _ = await _login_and_build_refresh_uc(
        sample_user, sample_password, jwt_service, hash_service, fake_uow, test_settings, fake_clock
    )
    fake_clock.advance(days=test_settings.refresh_token_ttl_days + 1)

    with pytest.raises(UnauthorizedException):
        await refresh_uc.execute(token=token_1)


async def test_refresh_rejects_unknown_token_and_inactive_or_locked_user(
    sample_user: User,
    sample_password: str,
    jwt_service: JwtService,
    hash_service: HashService,
    fake_uow: FakeUnitOfWork,
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    token_1, refresh_uc, user_repo, _ = await _login_and_build_refresh_uc(
        sample_user, sample_password, jwt_service, hash_service, fake_uow, test_settings, fake_clock
    )

    unpersisted = jwt_service.create_refresh_token(uuid4(), uuid4(), sample_user.id)
    with pytest.raises(UnauthorizedException):
        await refresh_uc.execute(token=unpersisted.token)

    # Lock user
    user_repo._users[sample_user.id].locked_until = fake_clock.now() + timedelta(minutes=10)
    with pytest.raises(TooManyRequestsException):
        await refresh_uc.execute(token=token_1)

    # Unlock but deactivate user
    user_repo._users[sample_user.id].locked_until = None
    user_repo._users[sample_user.id].is_active = False
    with pytest.raises(UnauthorizedException):
        await refresh_uc.execute(token=token_1)

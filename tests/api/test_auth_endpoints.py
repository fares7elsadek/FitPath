from collections.abc import AsyncIterator

import httpx
from httpx import ASGITransport
import pytest

from app.config import Settings
from app.main import create_app
from app.modules.auth.domain.entities.user_entity import User
from app.modules.auth.infrastructure.dependencies.infrastructure_dependencies import (
    get_refresh_token_repository,
    get_user_repository,
)
from app.shared.infrastructure.uow import get_uow
from tests.conftest import (
    FakeClock,
    FakeRefreshTokenRepository,
    FakeUnitOfWork,
    FakeUserRepository,
)


@pytest.fixture
async def auth_api_client(
    test_settings: Settings,
    fake_clock: FakeClock,
    sample_user: User,
) -> AsyncIterator[
    tuple[httpx.AsyncClient, FakeUserRepository, FakeRefreshTokenRepository, FakeUnitOfWork]
]:
    user_repo = FakeUserRepository([sample_user])
    token_repo = FakeRefreshTokenRepository()
    uow = FakeUnitOfWork()

    app = create_app(settings=test_settings, clock=fake_clock)
    app.dependency_overrides[get_user_repository] = lambda: user_repo
    app.dependency_overrides[get_refresh_token_repository] = lambda: token_repo
    app.dependency_overrides[get_uow] = lambda: uow

    async with httpx.AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        yield client, user_repo, token_repo, uow

    app.dependency_overrides.clear()


async def test_no_public_registration_endpoint(
    auth_api_client: tuple[
        httpx.AsyncClient, FakeUserRepository, FakeRefreshTokenRepository, FakeUnitOfWork
    ],
) -> None:
    client, _, _, _ = auth_api_client
    res = await client.post("/api/v1/auth/register", json={"email": "a@b.com", "password": "x"})
    assert res.status_code == 404


async def test_full_auth_lifecycle_login_me_refresh_reuse_logout(
    auth_api_client: tuple[
        httpx.AsyncClient, FakeUserRepository, FakeRefreshTokenRepository, FakeUnitOfWork
    ],
    sample_user: User,
    sample_password: str,
    fake_clock: FakeClock,
) -> None:
    client, _, _, _ = auth_api_client

    # 1. Login
    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": sample_user.email, "password": sample_password},
    )
    assert login_res.status_code == 200
    body = login_res.json()
    assert body["token_type"] == "bearer"
    assert body["user"]["email"] == sample_user.email
    assert "set-cookie" not in login_res.headers  # JSON-body transport only
    access_1 = body["access_token"]
    refresh_1 = body["refresh_token"]

    # 2. GET /me with access token
    me_res = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {access_1}"},
    )
    assert me_res.status_code == 200
    assert me_res.json()["username"] == sample_user.username

    # 3. Rotate via /refresh
    fake_clock.advance(minutes=10)
    ref_res = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh_1},
    )
    assert ref_res.status_code == 200
    ref_body = ref_res.json()
    access_2 = ref_body["access_token"]
    refresh_2 = ref_body["refresh_token"]
    assert refresh_2 != refresh_1

    # New access token works on /me
    me_res_2 = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {access_2}"},
    )
    assert me_res_2.status_code == 200

    # 4. Replaying old refresh_1 triggers reuse detection and revokes refresh_2 too
    replay_res = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh_1},
    )
    assert replay_res.status_code == 401
    assert replay_res.headers.get("www-authenticate") == "Bearer"

    revoked_res = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh_2},
    )
    assert revoked_res.status_code == 401

    # 5. Re-login and logout cleanly
    login_res_2 = await client.post(
        "/api/v1/auth/login",
        json={"email": sample_user.email, "password": sample_password},
    )
    access_3 = login_res_2.json()["access_token"]
    refresh_3 = login_res_2.json()["refresh_token"]

    logout_res = await client.post(
        "/api/v1/auth/logout",
        headers={"Authorization": f"Bearer {access_3}"},
        json={"refresh_token": refresh_3},
    )
    assert logout_res.status_code == 200

    after_logout = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh_3},
    )
    assert after_logout.status_code == 401


async def test_login_invalid_credentials_and_lockout_http_responses(
    auth_api_client: tuple[
        httpx.AsyncClient, FakeUserRepository, FakeRefreshTokenRepository, FakeUnitOfWork
    ],
    sample_user: User,
    sample_password: str,
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    client, _, _, _ = auth_api_client

    unknown_res = await client.post(
        "/api/v1/auth/login",
        json={"email": "nobody@example.com", "password": "wrong"},
    )
    assert unknown_res.status_code == 401
    assert unknown_res.headers.get("www-authenticate") == "Bearer"

    for _ in range(test_settings.login_max_failures):
        bad_res = await client.post(
            "/api/v1/auth/login",
            json={"email": sample_user.email, "password": "wrong"},
        )
        assert bad_res.status_code == 401
        assert bad_res.json()["error"] == unknown_res.json()["error"]

    # Locked out even with correct password
    locked_res = await client.post(
        "/api/v1/auth/login",
        json={"email": sample_user.email, "password": sample_password},
    )
    assert locked_res.status_code == 429
    assert "retry-after" in locked_res.headers

    # After lockout expires, login succeeds
    fake_clock.advance(minutes=test_settings.login_lockout_minutes)
    ok_res = await client.post(
        "/api/v1/auth/login",
        json={"email": sample_user.email, "password": sample_password},
    )
    assert ok_res.status_code == 200


async def test_me_requires_valid_access_token(
    auth_api_client: tuple[
        httpx.AsyncClient, FakeUserRepository, FakeRefreshTokenRepository, FakeUnitOfWork
    ],
    sample_user: User,
    sample_password: str,
    fake_clock: FakeClock,
    test_settings: Settings,
) -> None:
    client, _, _, _ = auth_api_client

    # Missing header
    no_auth = await client.get("/api/v1/auth/me")
    assert no_auth.status_code == 401
    assert no_auth.headers.get("www-authenticate") == "Bearer"

    # Refresh token rejected on /me
    login_res = await client.post(
        "/api/v1/auth/login",
        json={"email": sample_user.email, "password": sample_password},
    )
    refresh_token = login_res.json()["refresh_token"]
    access_token = login_res.json()["access_token"]

    wrong_type = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {refresh_token}"},
    )
    assert wrong_type.status_code == 401

    # Expired access token rejected
    fake_clock.advance(minutes=test_settings.access_token_ttl_minutes + 1)
    expired = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert expired.status_code == 401

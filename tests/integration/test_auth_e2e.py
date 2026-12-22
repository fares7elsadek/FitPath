from collections.abc import AsyncIterator

import httpx
from httpx import ASGITransport
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.cli import seed_user_in_session
from app.main import create_app
from app.modules.auth.infrastructure.repositories.sqlalchemy_user_repository import (
    SqlAlchemyUserRepository,
)
from app.shared.infrastructure.database import get_db
from tests.conftest import FakeClock, make_test_settings

pytestmark = pytest.mark.integration


async def test_failed_login_persists_lockout_in_real_postgres(
    db_session: AsyncSession,
) -> None:
    """End-to-end regression test for Bug 2 (failed logins rolling back in get_db)."""
    settings = make_test_settings(
        seed_user_email="e2e@example.com",
        seed_user_password="RealPassword123!",
        seed_user_username="e2e_user",
        login_max_failures=3,
        login_lockout_minutes=10,
    )
    clock = FakeClock()

    assert await seed_user_in_session(db_session, settings) == "created"

    app = create_app(settings=settings, clock=clock)

    async def override_get_db() -> AsyncIterator[AsyncSession]:
        try:
            yield db_session
            await db_session.commit()
        except Exception:
            await db_session.rollback()
            raise

    app.dependency_overrides[get_db] = override_get_db

    async with httpx.AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        # 3 failed attempts must persist and lock the user even though 401 raises
        for _ in range(3):
            res = await client.post(
                "/api/v1/auth/login",
                json={"email": "e2e@example.com", "password": "wrong-password"},
            )
            assert res.status_code == 401

        user_repo = SqlAlchemyUserRepository(db_session)
        user = await user_repo.get_user_by_email("e2e@example.com")
        assert user is not None
        assert user.locked_until is not None

        # 4th attempt with the CORRECT password is blocked with 429
        blocked = await client.post(
            "/api/v1/auth/login",
            json={"email": "e2e@example.com", "password": "RealPassword123!"},
        )
        assert blocked.status_code == 429

        # Advance past lockout -> login, /me, /refresh, replay detection all work
        clock.advance(minutes=11)
        ok = await client.post(
            "/api/v1/auth/login",
            json={"email": "E2E@EXAMPLE.COM", "password": "RealPassword123!"},
        )
        assert ok.status_code == 200
        tokens = ok.json()
        assert "refresh_token" not in tokens
        cookie_name = settings.refresh_cookie_name
        old_refresh = ok.cookies.get(cookie_name)
        assert old_refresh is not None

        me = await client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {tokens['access_token']}"},
        )
        assert me.status_code == 200
        assert me.json()["email"] == "e2e@example.com"

        rotated = await client.post("/api/v1/auth/refresh")
        assert rotated.status_code == 200
        new_refresh = rotated.cookies.get(cookie_name)
        assert new_refresh is not None
        assert new_refresh != old_refresh

        # Replay old refresh token -> 401 AND revokes new_refresh permanently in DB
        client.cookies.clear()
        client.cookies.set(cookie_name, old_refresh, path=settings.refresh_cookie_path)
        replay = await client.post("/api/v1/auth/refresh")
        assert replay.status_code == 401

        client.cookies.clear()
        client.cookies.set(cookie_name, new_refresh, path=settings.refresh_cookie_path)
        after_replay = await client.post("/api/v1/auth/refresh")
        assert after_replay.status_code == 401

    app.dependency_overrides.clear()

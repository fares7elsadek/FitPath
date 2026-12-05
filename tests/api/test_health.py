from contextlib import asynccontextmanager
from typing import Any
from unittest.mock import AsyncMock

import httpx
from httpx import ASGITransport

from app.main import create_app
from tests.conftest import make_test_settings


async def test_health_endpoint_returns_200_and_request_id() -> None:
    app = create_app(settings=make_test_settings())
    async with httpx.AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        res = await client.get("/health", headers={"X-Request-ID": "req-123"})

    assert res.status_code == 200
    assert res.json() == {"status": "healthy"}
    assert res.headers["X-Request-ID"] == "req-123"


async def test_ready_returns_200_when_db_and_pgvector_present() -> None:
    app = create_app(settings=make_test_settings())

    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(return_value=None)
    mock_session.scalar = AsyncMock(return_value="vector")

    @asynccontextmanager
    async def fake_sessionmaker() -> Any:
        yield mock_session

    app.state.sessionmaker = fake_sessionmaker

    async with httpx.AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        res = await client.get("/ready")

    assert res.status_code == 200
    assert res.json() == {"status": "ready"}
    assert "X-Request-ID" in res.headers


async def test_ready_returns_503_when_pgvector_missing_or_db_down() -> None:
    app = create_app(settings=make_test_settings())

    # Case 1: vector extension missing
    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(return_value=None)
    mock_session.scalar = AsyncMock(return_value=None)

    @asynccontextmanager
    async def missing_ext_sessionmaker() -> Any:
        yield mock_session

    app.state.sessionmaker = missing_ext_sessionmaker

    async with httpx.AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        res_missing = await client.get("/ready")
    assert res_missing.status_code == 503
    assert res_missing.json()["status"] == "unready"

    # Case 2: database connection error
    @asynccontextmanager
    async def failing_sessionmaker() -> Any:
        raise RuntimeError("connection refused")
        yield  # pragma: no cover

    app.state.sessionmaker = failing_sessionmaker

    async with httpx.AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        res_down = await client.get("/ready")
    assert res_down.status_code == 503
    assert res_down.json()["status"] == "unready"

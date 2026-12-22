from collections.abc import AsyncIterator
import os
from pathlib import Path

from alembic import command
from alembic.config import Config
import pytest
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncEngine,
    AsyncSession,
    create_async_engine,
)

from app.config import asyncpg_connect_args, get_settings, normalize_asyncpg_url

DEFAULT_TEST_DATABASE_URL = "postgresql+asyncpg://admin:password@localhost:5433/fitpath_test"


def get_test_database_url() -> str:
    env_url = os.environ.get("TEST_DATABASE_URL")
    if env_url:
        return env_url
    try:
        settings = get_settings()
        if settings.test_database_url is not None:
            return settings.test_database_url.unicode_string()
    except Exception:
        pass
    return DEFAULT_TEST_DATABASE_URL


def make_alembic_config(db_url: str) -> Config:
    root = Path(__file__).resolve().parents[2]
    cfg = Config(str(root / "alembic.ini"))
    cfg.set_main_option("script_location", str(root / "migrations"))
    cfg.set_main_option("sqlalchemy.url", normalize_asyncpg_url(db_url))
    return cfg


@pytest.fixture(scope="session")
async def pg_engine() -> AsyncIterator[AsyncEngine]:
    db_url = get_test_database_url()
    cfg = make_alembic_config(db_url)

    engine = create_async_engine(
        normalize_asyncpg_url(db_url),
        pool_pre_ping=True,
        connect_args=asyncpg_connect_args(db_url),
    )

    # Run migrations once on the test DB using the same async engine connection
    async with engine.connect() as conn:
        await conn.run_sync(lambda sync_conn: _upgrade_head(cfg, sync_conn))
        await conn.commit()

    try:
        yield engine
    finally:
        await engine.dispose()


def _upgrade_head(cfg: Config, connection: object) -> None:
    cfg.attributes["connection"] = connection
    command.upgrade(cfg, "heads")


@pytest.fixture
async def db_session(pg_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """Provide an isolated AsyncSession that rolls back after each test.

    Uses `join_transaction_mode="create_savepoint"` so `await session.commit()`
    inside use cases/CLI works identically to production while still rolling back
    the outer connection transaction at test teardown.
    """
    conn: AsyncConnection = await pg_engine.connect()
    trans = await conn.begin()
    session = AsyncSession(
        bind=conn,
        expire_on_commit=False,
        join_transaction_mode="create_savepoint",
    )
    try:
        yield session
    finally:
        await session.close()
        await trans.rollback()
        await conn.close()

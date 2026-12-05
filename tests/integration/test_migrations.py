from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.auth.infrastructure.models.refreshtoken_model import (  # noqa: F401
    RefreshTokenModel,
)
from app.modules.auth.infrastructure.models.user_model import UserModel  # noqa: F401
from app.shared.infrastructure.database import Base
from tests.integration.conftest import get_test_database_url, make_alembic_config

pytestmark = pytest.mark.integration


async def test_migrations_upgrade_downgrade_roundtrip_and_no_drift(
    pg_engine: AsyncEngine,
) -> None:
    cfg = make_alembic_config(get_test_database_url())

    def _run_roundtrip(sync_conn: object) -> list[object]:
        cfg.attributes["connection"] = sync_conn
        command.downgrade(cfg, "base")
        command.upgrade(cfg, "head")

        mc = MigrationContext.configure(
            sync_conn,  # type: ignore[arg-type]
            opts={"compare_type": True, "compare_server_default": True},
        )
        return compare_metadata(mc, Base.metadata)

    async with pg_engine.connect() as conn:
        diffs = await conn.run_sync(_run_roundtrip)

        # Verify required extensions are installed
        exts = set(
            (
                await conn.execute(
                    text(
                        "SELECT extname FROM pg_extension "
                        "WHERE extname IN ('vector', 'pg_trgm', 'citext')"
                    )
                )
            )
            .scalars()
            .all()
        )
        await conn.commit()

    assert exts == {"vector", "pg_trgm", "citext"}
    assert diffs == [], f"Unexpected Alembic schema drift: {diffs}"

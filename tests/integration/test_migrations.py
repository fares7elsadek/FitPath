from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.shared.infrastructure.database import Base
import app.shared.infrastructure.models  # noqa: F401
from tests.integration.conftest import get_test_database_url, make_alembic_config

pytestmark = pytest.mark.integration


def _include_object(
    obj: object,
    name: str | None,
    type_: str,
    reflected: bool,
    compare_to: object,
) -> bool:
    _ = obj, type_, reflected, compare_to
    return not (name and name.startswith("procrastinate_"))


async def test_migrations_upgrade_downgrade_roundtrip_and_no_drift(
    pg_engine: AsyncEngine,
) -> None:
    cfg = make_alembic_config(get_test_database_url())

    def _run_roundtrip(sync_conn: object) -> list[object]:
        cfg.attributes["connection"] = sync_conn
        # Downgrade only our application branch (Procrastinate's branch is irreversible)
        command.downgrade(cfg, "8b3c6d5e4f08@base")
        command.upgrade(cfg, "heads")

        mc = MigrationContext.configure(
            sync_conn,  # type: ignore[arg-type]
            opts={
                "compare_type": True,
                "compare_server_default": True,
                "include_object": _include_object,
            },
        )
        return list(compare_metadata(mc, Base.metadata))

    async with pg_engine.connect() as conn:
        diffs = await conn.run_sync(_run_roundtrip)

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
        procrastinate_table = await conn.scalar(
            text(
                "SELECT tablename FROM pg_tables "
                "WHERE schemaname = 'public' AND tablename = 'procrastinate_jobs'"
            )
        )
        await conn.commit()

    assert exts == {"vector", "pg_trgm", "citext"}
    assert procrastinate_table == "procrastinate_jobs"
    assert diffs == [], f"Unexpected Alembic schema drift: {diffs}"

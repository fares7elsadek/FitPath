import asyncio
import sys
from uuid import uuid4

from procrastinate.testing import InMemoryConnector
import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.sources.infrastructure.queue import ProcrastinateScanQueue
from app.shared.infrastructure.worker import create_procrastinate_app
from tests.conftest import make_test_settings
from tests.integration.conftest import get_test_database_url


async def test_procrastinate_scan_queue_deduplicates_with_in_memory_connector() -> None:
    connector = InMemoryConnector()
    p_app = create_procrastinate_app(connector=connector)
    queue = ProcrastinateScanQueue(p_app)
    sid = uuid4()

    async with p_app.open_async():
        assert await queue.enqueue_scan(sid) is True
        assert await queue.enqueue_scan(sid) is False  # blocked by queueing_lock
        assert len(connector.jobs) == 1
        job = next(iter(connector.jobs.values()))
        assert job["task_name"] == "sources:scan_source"
        assert job["args"] == {"source_id": str(sid)}
        assert job["queueing_lock"] == f"scan:{sid}"
        assert job["lock"] == f"scan:{sid}"


@pytest.mark.integration
async def test_procrastinate_psycopg_connector_enqueues_and_locks_in_postgres(
    pg_engine: AsyncEngine,
) -> None:
    """Verify Procrastinate + PsycopgConnector works against real PostgreSQL."""
    db_url = make_url(get_test_database_url())
    ssl_mode = db_url.query.get("sslmode") or db_url.query.get("ssl")
    if isinstance(ssl_mode, tuple):
        ssl_mode = ssl_mode[0] if ssl_mode else None
    settings = make_test_settings(
        db_user=db_url.username or "admin",
        db_password=db_url.password or "password",
        db_host=db_url.host or "localhost",
        db_port=db_url.port or 5433,
        db_name=db_url.database or "fitpath_test",
        db_ssl=ssl_mode,
    )
    sid = uuid4()

    async def _run() -> tuple[bool, bool]:
        p_app = create_procrastinate_app(settings=settings)
        queue = ProcrastinateScanQueue(p_app)
        async with p_app.open_async():
            first = await queue.enqueue_scan(sid)
            second = await queue.enqueue_scan(sid)
            return first, second

    if sys.platform == "win32":
        # Psycopg 3 async requires SelectorEventLoop on Windows; run in a clean selector loop thread
        def _run_in_selector_loop() -> tuple[bool, bool]:
            loop = asyncio.SelectorEventLoop()
            try:
                return loop.run_until_complete(_run())
            finally:
                loop.close()

        first, second = await asyncio.to_thread(_run_in_selector_loop)
    else:
        first, second = await _run()

    try:
        assert first is True
        assert second is False
    finally:
        # Clean up test job row from procrastinate_jobs
        async with pg_engine.begin() as conn:
            await conn.execute(
                text("DELETE FROM procrastinate_jobs WHERE queueing_lock = :lock"),
                {"lock": f"scan:{sid}"},
            )

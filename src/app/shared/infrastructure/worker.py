import asyncio
from dataclasses import dataclass
import sys

import procrastinate
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import Settings, get_settings
from app.shared.domain.clock import Clock, SystemClock
from app.shared.infrastructure.http_client import OutboundHttpClient
import app.shared.infrastructure.models  # noqa: F401


@dataclass
class WorkerRuntime:
    settings: Settings
    sessionmaker: async_sessionmaker[AsyncSession]
    http_client: OutboundHttpClient
    procrastinate_app: procrastinate.App
    clock: Clock


_current_runtime: WorkerRuntime | None = None


def set_worker_runtime(runtime: WorkerRuntime | None) -> None:
    global _current_runtime
    _current_runtime = runtime


def get_worker_runtime() -> WorkerRuntime:
    if _current_runtime is None:
        raise RuntimeError(
            "WorkerRuntime is not initialized. Start via 'fitpath worker' or set_worker_runtime()."
        )
    return _current_runtime


def configure_windows_event_loop() -> None:
    """Psycopg 3 async requires SelectorEventLoop on native Windows."""
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())


def create_procrastinate_app(
    settings: Settings | None = None,
    connector: procrastinate.BaseConnector | None = None,
) -> procrastinate.App:
    from app.modules.filtering.application.tasks import build_filtering_blueprint  # noqa: PLC0415
    from app.modules.sources.application.tasks import build_sources_blueprint  # noqa: PLC0415

    resolved_connector: procrastinate.BaseConnector
    if connector is not None:
        resolved_connector = connector
    else:
        app_settings = settings or get_settings()
        resolved_connector = procrastinate.PsycopgConnector(
            conninfo=app_settings.psycopg_database_url(),
        )

    app = procrastinate.App(connector=resolved_connector)
    app.add_tasks_from(build_sources_blueprint(), namespace="sources")
    app.add_tasks_from(build_filtering_blueprint(), namespace="filtering")
    return app


def create_outbound_http_client(settings: Settings) -> OutboundHttpClient:
    return OutboundHttpClient(
        timeout_seconds=settings.http_timeout_seconds,
        max_retries=settings.http_max_retries,
        rate_limit_per_second=settings.http_rate_limit_per_second,
        user_agent=settings.http_user_agent,
    )


def default_clock() -> Clock:
    return SystemClock()

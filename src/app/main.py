from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.config import Settings, get_settings
from app.modules.applications.api.routers.applications import applications_router
from app.modules.applications.infrastructure.renderers.rendercv_renderer import (
    RenderCvDocumentRenderer,
)
from app.modules.auth.api.routers.auth import auth_router
from app.modules.companies.api.routers.companies import companies_router
from app.modules.filtering.api.routers.filters import filters_router
from app.modules.jobs.api.routers.jobs import jobs_router
from app.modules.sources.api.routers.sources import sources_router
import app.modules.sources.infrastructure.providers  # noqa: F401
from app.shared.api.exception_handlers import (
    app_exception_handler,
    unhandled_exception_handler,
)
from app.shared.api.middleware import RequestIDMiddleware
from app.shared.domain.clock import Clock, SystemClock
from app.shared.domain.exceptions import AppException
from app.shared.infrastructure.logging import configure_logging
import app.shared.infrastructure.models  # noqa: F401
from app.shared.infrastructure.worker import (
    create_outbound_http_client,
    create_procrastinate_app,
)

logger = logging.getLogger(__name__)


def create_app(
    settings: Settings | None = None,
    clock: Clock | None = None,
) -> FastAPI:
    app_settings = settings or get_settings()
    app_clock: Clock = clock or SystemClock()

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        configure_logging(
            level=app_settings.log_level,
            json_logs=app_settings.log_json,
        )
        engine = create_async_engine(
            app_settings.asyncpg_database_url(),
            echo=app_settings.db_echo,
            pool_size=10,
            max_overflow=20,
            pool_pre_ping=True,
            connect_args=app_settings.asyncpg_connect_args(),
        )
        application.state.engine = engine
        application.state.sessionmaker = async_sessionmaker(
            bind=engine,
            class_=AsyncSession,
            expire_on_commit=False,
        )
        http_client = create_outbound_http_client(app_settings)
        application.state.http_client = http_client

        procrastinate_app = create_procrastinate_app(settings=app_settings)
        application.state.procrastinate_app = procrastinate_app

        async with procrastinate_app.open_async():
            logger.info("Application startup completed.")
            try:
                yield
            finally:
                logger.info("Application shutdown started.")
                await http_client.aclose()
                await engine.dispose()
                logger.info("Application shutdown completed.")

    application = FastAPI(
        title=app_settings.app_name,
        version=app_settings.app_version,
        lifespan=lifespan,
    )
    application.state.settings = app_settings
    application.state.clock = app_clock
    application.state.http_client = create_outbound_http_client(app_settings)
    application.state.document_renderer = RenderCvDocumentRenderer(
        max_concurrency=1,
        timeout_seconds=30.0,
    )

    application.add_middleware(RequestIDMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=app_settings.cors_origins,
        allow_credentials=bool(app_settings.cors_origins),
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition", "X-Document-Filename", "X-Request-ID"],
    )

    application.add_exception_handler(AppException, app_exception_handler)
    application.add_exception_handler(Exception, unhandled_exception_handler)

    application.include_router(auth_router, prefix="/api/v1")
    application.include_router(companies_router, prefix="/api/v1")
    application.include_router(sources_router, prefix="/api/v1")
    application.include_router(jobs_router, prefix="/api/v1")
    application.include_router(filters_router, prefix="/api/v1")
    application.include_router(applications_router, prefix="/api/v1")

    @application.get("/health", tags=["Health"])
    async def health() -> dict[str, str]:
        """Lightweight liveness probe (does NOT check DB)."""
        return {"status": "healthy"}

    @application.get("/ready", tags=["Health"])
    async def ready(request: Request) -> JSONResponse:
        """Readiness probe verifying PostgreSQL connectivity and pgvector."""
        try:
            async with request.app.state.sessionmaker() as session:
                await session.execute(text("SELECT 1"))
                ext = await session.scalar(
                    text("SELECT extname FROM pg_extension WHERE extname = 'vector'")
                )
            if ext is None:
                return JSONResponse(
                    status_code=503,
                    content={"status": "unready", "detail": "pgvector extension missing"},
                )
        except Exception:
            logger.exception("Readiness probe failed.")
            return JSONResponse(
                status_code=503,
                content={"status": "unready", "detail": "database unavailable"},
            )
        return JSONResponse(status_code=200, content={"status": "ready"})

    return application

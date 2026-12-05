from fastapi import FastAPI
from app.config import get_settings, Settings
from contextlib import asynccontextmanager
from fastapi.middleware.cors import CORSMiddleware
from app.shared.domain.exceptions import AppException
from app.shared.api.exception_handlers import app_exception_handler
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
import logging
from app.modules.auth.api.routers.auth import auth_router

logger = logging.getLogger(__name__)
settings: Settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    engine = None
    try:

        # Database setup
        engine = create_async_engine(
            settings.database_url.unicode_string(),
            echo= settings.db_echo,
            pool_size=10,
            max_overflow=20,
            pool_pre_ping=True,
        )

        app.sessiondb_local = async_sessionmaker(
            bind=engine,
            class_=AsyncSession,
            expire_on_commit=False,
        )

        yield

    finally:
        logger.info("Application shutdown started.")

        if engine is not None:
            await engine.dispose()

        logger.info("Application shutdown completed.")



app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Tighten in production
    allow_methods=["*"],
    allow_headers=["*"],
)

app.add_exception_handler(AppException, app_exception_handler)

app.include_router(auth_router, prefix="/api/v1")

@app.get("/health", tags=["Health"])
async def health():
    """Lightweight liveness probe (does NOT check DB)."""
    return {"status": "healthy"}
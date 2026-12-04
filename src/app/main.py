from fastapi import FastAPI
from app.config import get_settings, Settings
from contextlib import asynccontextmanager
from fastapi.middleware.cors import CORSMiddleware
from .shared.domain.exceptions import AppException
from .shared.api.exception_handlers import app_exception_handler

@asynccontextmanager
async def lifespan(app: FastAPI):
    pass

settings: Settings = get_settings()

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

@app.get("/health", tags=["Health"])
async def health():
    """Lightweight liveness probe (does NOT check DB)."""
    return {"status": "healthy"}
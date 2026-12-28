from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.filtering.domain.repository.filter_repository import FilterRepository
from app.modules.filtering.domain.services.LLMInterface import LLMInterface
from app.modules.filtering.domain.services.queue import FilteringQueue
from app.modules.filtering.infrastructure.llms.GeminiProvider import build_llm_provider
from app.modules.filtering.infrastructure.queue import ProcrastinateFilteringQueue
from app.modules.filtering.infrastructure.repositories.sqlalchemy_filter_repository import (
    SqlAlchemyFilterRepository,
)
from app.shared.infrastructure.database import get_db
from app.shared.infrastructure.encryption import SecretEncryptionService


def get_filter_repository(
    session: Annotated[AsyncSession, Depends(get_db)],
) -> FilterRepository:
    return SqlAlchemyFilterRepository(session=session)


def get_filtering_queue(request: Request) -> FilteringQueue:
    return ProcrastinateFilteringQueue(request.app.state.procrastinate_app)


def get_encryption_service(request: Request) -> SecretEncryptionService | None:
    svc: SecretEncryptionService | None = getattr(
        request.app.state, "encryption_service", None
    )
    if svc is not None:
        return svc
    settings = getattr(request.app.state, "settings", None)
    if settings is None:
        return None
    return SecretEncryptionService(settings.encryption_key)


def get_llm_provider(request: Request) -> LLMInterface | None:
    provider: LLMInterface | None = getattr(request.app.state, "llm_provider", None)
    if provider is not None:
        return provider
    settings = getattr(request.app.state, "settings", None)
    if settings is None:
        return None
    return build_llm_provider(settings)


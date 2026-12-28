from typing import Annotated

from fastapi import Depends

from app.config import Settings
from app.dependencies import get_app_settings, get_clock
from app.modules.filtering.application.use_cases.filter_use_cases import FilterService
from app.modules.filtering.domain.repository.filter_repository import FilterRepository
from app.modules.filtering.domain.services.LLMInterface import LLMInterface
from app.modules.filtering.domain.services.queue import FilteringQueue
from app.modules.filtering.infrastructure.dependencies.infrastructure_dependencies import (
    get_encryption_service,
    get_filter_repository,
    get_filtering_queue,
    get_llm_provider,
)
from app.modules.jobs.domain.repository.job_repository import JobRepository
from app.modules.jobs.infrastructure.dependencies.infrastructure_dependencies import (
    get_job_repository,
)
from app.shared.domain.clock import Clock
from app.shared.domain.uow import UnitOfWork
from app.shared.infrastructure.encryption import SecretEncryptionService
from app.shared.infrastructure.uow import get_uow


def get_filter_service(
    filter_repo: Annotated[FilterRepository, Depends(get_filter_repository)],
    job_repo: Annotated[JobRepository, Depends(get_job_repository)],
    uow: Annotated[UnitOfWork, Depends(get_uow)],
    filtering_queue: Annotated[FilteringQueue, Depends(get_filtering_queue)],
    clock: Annotated[Clock, Depends(get_clock)],
    settings: Annotated[Settings, Depends(get_app_settings)],
    llm_provider: Annotated[LLMInterface | None, Depends(get_llm_provider)],
    encryption_service: Annotated[
        SecretEncryptionService | None, Depends(get_encryption_service)
    ],
) -> FilterService:
    return FilterService(
        filter_repo=filter_repo,
        job_repo=job_repo,
        uow=uow,
        filtering_queue=filtering_queue,
        clock=clock,
        llm_provider=llm_provider,
        settings=settings,
        encryption_service=encryption_service,
    )

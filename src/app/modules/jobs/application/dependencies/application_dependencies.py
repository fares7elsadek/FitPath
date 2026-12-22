from typing import Annotated

from fastapi import Depends

from app.dependencies import get_clock
from app.modules.filtering.domain.repository.filter_repository import FilterRepository
from app.modules.filtering.domain.services.queue import FilteringQueue
from app.modules.filtering.infrastructure.dependencies.infrastructure_dependencies import (
    get_filter_repository,
    get_filtering_queue,
)
from app.modules.jobs.application.use_cases.job_use_cases import JobService
from app.modules.jobs.domain.repository.job_repository import JobRepository
from app.modules.jobs.infrastructure.dependencies.infrastructure_dependencies import (
    get_job_repository,
)
from app.shared.domain.clock import Clock
from app.shared.domain.uow import UnitOfWork
from app.shared.infrastructure.uow import get_uow


def get_job_service(
    job_repo: Annotated[JobRepository, Depends(get_job_repository)],
    filter_repo: Annotated[FilterRepository, Depends(get_filter_repository)],
    uow: Annotated[UnitOfWork, Depends(get_uow)],
    filtering_queue: Annotated[FilteringQueue, Depends(get_filtering_queue)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> JobService:
    return JobService(
        job_repo=job_repo,
        filter_repo=filter_repo,
        uow=uow,
        filtering_queue=filtering_queue,
        clock=clock,
    )

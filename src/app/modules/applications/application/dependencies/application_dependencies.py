from typing import Annotated

from fastapi import Depends

from app.dependencies import get_clock
from app.modules.applications.application.use_cases.application_use_cases import (
    ApplicationService,
)
from app.modules.applications.domain.repository.application_repository import (
    ApplicationRepository,
)
from app.modules.applications.domain.services.document_renderer import DocumentRenderer
from app.modules.applications.infrastructure.dependencies.infrastructure_dependencies import (
    get_application_repository,
    get_document_renderer,
)
from app.modules.jobs.domain.repository.job_repository import JobRepository
from app.modules.jobs.infrastructure.dependencies.infrastructure_dependencies import (
    get_job_repository,
)
from app.shared.domain.clock import Clock
from app.shared.domain.uow import UnitOfWork
from app.shared.infrastructure.uow import get_uow


def get_application_service(
    app_repo: Annotated[ApplicationRepository, Depends(get_application_repository)],
    job_repo: Annotated[JobRepository, Depends(get_job_repository)],
    renderer: Annotated[DocumentRenderer, Depends(get_document_renderer)],
    uow: Annotated[UnitOfWork, Depends(get_uow)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> ApplicationService:
    return ApplicationService(
        app_repo=app_repo,
        job_repo=job_repo,
        renderer=renderer,
        uow=uow,
        clock=clock,
    )

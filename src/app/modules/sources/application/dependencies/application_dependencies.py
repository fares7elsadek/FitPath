from typing import Annotated

from fastapi import Depends

from app.config import Settings
from app.dependencies import get_app_settings, get_clock
from app.modules.companies.application.dependencies.application_dependencies import (
    get_company_service,
)
from app.modules.companies.application.use_cases.company_use_cases import CompanyService
from app.modules.sources.application.use_cases.source_crud_use_cases import SourceService
from app.modules.sources.domain.repository.scan_run_repository import ScanRunRepository
from app.modules.sources.domain.repository.source_repository import JobSourceRepository
from app.modules.sources.domain.services.queue import ScanQueue
from app.modules.sources.infrastructure.dependencies.infrastructure_dependencies import (
    get_http_client,
    get_job_source_repository,
    get_scan_queue,
    get_scan_run_repository,
)
from app.shared.domain.clock import Clock
from app.shared.domain.uow import UnitOfWork
from app.shared.infrastructure.http_client import OutboundHttpClient
from app.shared.infrastructure.uow import get_uow


def get_source_service(
    source_repo: Annotated[JobSourceRepository, Depends(get_job_source_repository)],
    scan_run_repo: Annotated[ScanRunRepository, Depends(get_scan_run_repository)],
    company_service: Annotated[CompanyService, Depends(get_company_service)],
    http_client: Annotated[OutboundHttpClient, Depends(get_http_client)],
    scan_queue: Annotated[ScanQueue, Depends(get_scan_queue)],
    uow: Annotated[UnitOfWork, Depends(get_uow)],
    settings: Annotated[Settings, Depends(get_app_settings)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> SourceService:
    return SourceService(
        source_repo=source_repo,
        scan_run_repo=scan_run_repo,
        company_service=company_service,
        http_client=http_client,
        scan_queue=scan_queue,
        uow=uow,
        settings=settings,
        clock=clock,
    )

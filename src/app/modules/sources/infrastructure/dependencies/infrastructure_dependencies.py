from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.sources.domain.repository.scan_run_repository import ScanRunRepository
from app.modules.sources.domain.repository.source_repository import JobSourceRepository
from app.modules.sources.domain.services.queue import ScanQueue
from app.modules.sources.infrastructure.queue import ProcrastinateScanQueue
from app.modules.sources.infrastructure.repositories.sqlalchemy_scan_run_repository import (
    SqlAlchemyScanRunRepository,
)
from app.modules.sources.infrastructure.repositories.sqlalchemy_source_repository import (
    SqlAlchemyJobSourceRepository,
)
from app.shared.infrastructure.database import get_db
from app.shared.infrastructure.http_client import OutboundHttpClient


def get_job_source_repository(
    session: Annotated[AsyncSession, Depends(get_db)],
) -> JobSourceRepository:
    return SqlAlchemyJobSourceRepository(session=session)


def get_scan_run_repository(
    session: Annotated[AsyncSession, Depends(get_db)],
) -> ScanRunRepository:
    return SqlAlchemyScanRunRepository(session=session)


def get_http_client(request: Request) -> OutboundHttpClient:
    return request.app.state.http_client  # type: ignore[no-any-return]


def get_scan_queue(request: Request) -> ScanQueue:
    return ProcrastinateScanQueue(request.app.state.procrastinate_app)

from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.applications.domain.repository.application_repository import (
    ApplicationRepository,
)
from app.modules.applications.domain.services.document_renderer import DocumentRenderer
from app.modules.applications.domain.services.job_url_extractor import JobUrlExtractor
from app.modules.applications.infrastructure.job_url_extractor import HttpJobUrlExtractor
from app.modules.applications.infrastructure.renderers.rendercv_renderer import (
    RenderCvDocumentRenderer,
)
from app.modules.applications.infrastructure.repositories.sqlalchemy_application_repository import (
    SqlAlchemyApplicationRepository,
)
from app.shared.infrastructure.database import get_db


def get_application_repository(
    session: Annotated[AsyncSession, Depends(get_db)],
) -> ApplicationRepository:
    return SqlAlchemyApplicationRepository(session=session)


def get_document_renderer(request: Request) -> DocumentRenderer:
    renderer = getattr(request.app.state, "document_renderer", None)
    if renderer is None:
        renderer = RenderCvDocumentRenderer(max_concurrency=1, timeout_seconds=30.0)
        request.app.state.document_renderer = renderer
    return renderer  # type: ignore[no-any-return]


def get_job_url_extractor(request: Request) -> JobUrlExtractor:
    return HttpJobUrlExtractor(http_client=request.app.state.http_client)

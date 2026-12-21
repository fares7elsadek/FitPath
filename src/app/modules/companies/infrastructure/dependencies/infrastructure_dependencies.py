from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.companies.domain.repository.company_repository import CompanyRepository
from app.modules.companies.infrastructure.logo_resolver import (
    CompanyLogoResolver,
    HttpCompanyLogoResolver,
)
from app.modules.companies.infrastructure.repositories.sqlalchemy_company_repository import (
    SqlAlchemyCompanyRepository,
)
from app.shared.infrastructure.database import get_db
from app.shared.infrastructure.http_client import OutboundHttpClient


def get_company_repository(
    session: Annotated[AsyncSession, Depends(get_db)],
) -> CompanyRepository:
    return SqlAlchemyCompanyRepository(session=session)


def get_company_logo_resolver(request: Request) -> CompanyLogoResolver:
    http_client: OutboundHttpClient = request.app.state.http_client
    return HttpCompanyLogoResolver(http_client=http_client)

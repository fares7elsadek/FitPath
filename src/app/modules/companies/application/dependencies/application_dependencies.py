from typing import Annotated

from fastapi import Depends

from app.dependencies import get_clock
from app.modules.companies.application.use_cases.company_use_cases import CompanyService
from app.modules.companies.domain.repository.company_repository import CompanyRepository
from app.modules.companies.infrastructure.dependencies.infrastructure_dependencies import (
    get_company_logo_resolver,
    get_company_repository,
)
from app.modules.companies.infrastructure.logo_resolver import CompanyLogoResolver
from app.shared.domain.clock import Clock
from app.shared.domain.uow import UnitOfWork
from app.shared.infrastructure.uow import get_uow


def get_company_service(
    company_repo: Annotated[CompanyRepository, Depends(get_company_repository)],
    logo_resolver: Annotated[CompanyLogoResolver, Depends(get_company_logo_resolver)],
    uow: Annotated[UnitOfWork, Depends(get_uow)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> CompanyService:
    return CompanyService(
        company_repo=company_repo,
        uow=uow,
        clock=clock,
        logo_resolver=logo_resolver,
    )

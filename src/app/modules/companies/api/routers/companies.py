from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status

from app.dependencies import get_current_user
from app.modules.companies.api.schemas.company_schemas import (
    CompanyAliasResponse,
    CompanyResponse,
    CreateAliasRequest,
    CreateCompanyRequest,
    UpdateCompanyRequest,
)
from app.modules.companies.application.dependencies.application_dependencies import (
    get_company_service,
)
from app.modules.companies.application.use_cases.company_use_cases import CompanyService
from app.shared.domain.pagination import Page, PageParams

companies_router = APIRouter(
    prefix="/companies",
    tags=["companies"],
    dependencies=[Depends(get_current_user)],
)


@companies_router.post(
    "",
    response_model=CompanyResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_company(
    request: CreateCompanyRequest,
    service: Annotated[CompanyService, Depends(get_company_service)],
) -> CompanyResponse:
    created = await service.create_company(
        name=request.name,
        website_domain=request.website_domain,
        careers_url=request.careers_url,
        logo_url=request.logo_url,
        notes=request.notes,
    )
    return CompanyResponse.model_validate(created)


@companies_router.get(
    "",
    response_model=Page[CompanyResponse],
)
async def list_companies(
    service: Annotated[CompanyService, Depends(get_company_service)],
    page: Annotated[int, Query(ge=1)] = 1,
    size: Annotated[int, Query(ge=1, le=100)] = 20,
    q: Annotated[str | None, Query()] = None,
) -> Page[CompanyResponse]:
    result = await service.list_companies(params=PageParams(page=page, size=size), query=q)
    return Page(
        items=[CompanyResponse.model_validate(c) for c in result.items],
        total=result.total,
        page=result.page,
        size=result.size,
        pages=result.pages,
    )


@companies_router.get(
    "/{company_id}",
    response_model=CompanyResponse,
)
async def get_company(
    company_id: UUID,
    service: Annotated[CompanyService, Depends(get_company_service)],
) -> CompanyResponse:
    company = await service.get_company(company_id)
    return CompanyResponse.model_validate(company)


@companies_router.patch(
    "/{company_id}",
    response_model=CompanyResponse,
)
async def update_company(
    company_id: UUID,
    request: UpdateCompanyRequest,
    service: Annotated[CompanyService, Depends(get_company_service)],
) -> CompanyResponse:
    updated = await service.update_company(
        company_id,
        name=request.name,
        website_domain=request.website_domain,
        careers_url=request.careers_url,
        logo_url=request.logo_url,
        notes=request.notes,
        fields_set=set(request.model_fields_set),
    )
    return CompanyResponse.model_validate(updated)


@companies_router.delete(
    "/{company_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_company(
    company_id: UUID,
    service: Annotated[CompanyService, Depends(get_company_service)],
) -> Response:
    await service.delete_company(company_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@companies_router.post(
    "/{company_id}/aliases",
    response_model=CompanyAliasResponse,
    status_code=status.HTTP_201_CREATED,
)
async def add_company_alias(
    company_id: UUID,
    request: CreateAliasRequest,
    service: Annotated[CompanyService, Depends(get_company_service)],
) -> CompanyAliasResponse:
    created = await service.add_alias(company_id, request.alias)
    return CompanyAliasResponse.model_validate(created)


@companies_router.delete(
    "/{company_id}/aliases/{alias_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_company_alias(
    company_id: UUID,
    alias_id: UUID,
    service: Annotated[CompanyService, Depends(get_company_service)],
) -> Response:
    await service.delete_alias(company_id, alias_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

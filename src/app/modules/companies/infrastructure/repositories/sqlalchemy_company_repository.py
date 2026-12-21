from datetime import UTC, datetime
from typing import Any, cast
from uuid import UUID

from sqlalchemy import delete, func, or_, select
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.companies.domain.entities.company_entity import (
    Company,
    CompanyAlias,
    normalize_company_name,
)
from app.modules.companies.infrastructure.models.company_model import (
    CompanyAliasModel,
    CompanyModel,
)
from app.shared.domain.exceptions import NotFoundException
from app.shared.domain.pagination import PageParams


class SqlAlchemyCompanyRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(self, company: Company) -> Company:
        model = CompanyModel(
            id=company.id,
            name=company.name,
            normalized_name=company.normalized_name,
            website_domain=company.website_domain,
            careers_url=company.careers_url,
            logo_url=company.logo_url,
            notes=company.notes,
            created_at=company.created_at,
            updated_at=company.updated_at,
        )
        self.session.add(model)
        await self.session.flush()
        await self.session.refresh(model)
        return Company.model_validate(model)

    async def get_by_id(self, company_id: UUID) -> Company | None:
        stmt = select(CompanyModel).where(CompanyModel.id == company_id)
        model = await self.session.scalar(stmt)
        return Company.model_validate(model) if model is not None else None

    async def get_by_normalized_name(self, normalized_name: str) -> Company | None:
        stmt = select(CompanyModel).where(CompanyModel.normalized_name == normalized_name)
        model = await self.session.scalar(stmt)
        return Company.model_validate(model) if model is not None else None

    async def get_by_domain(self, website_domain: str) -> Company | None:
        stmt = select(CompanyModel).where(CompanyModel.website_domain == website_domain)
        model = await self.session.scalar(stmt)
        return Company.model_validate(model) if model is not None else None

    async def get_by_alias_normalized(self, alias_normalized: str) -> Company | None:
        stmt = (
            select(CompanyModel)
            .join(CompanyAliasModel, CompanyAliasModel.company_id == CompanyModel.id)
            .where(CompanyAliasModel.alias_normalized == alias_normalized)
        )
        model = await self.session.scalar(stmt)
        return Company.model_validate(model) if model is not None else None

    async def list_companies(
        self,
        params: PageParams,
        query: str | None = None,
    ) -> tuple[list[Company], int]:
        base = select(CompanyModel)
        count_stmt = select(func.count(CompanyModel.id))

        if query and query.strip():
            raw_like = f"%{query.strip()}%"
            norm_like = f"%{normalize_company_name(query)}%"
            cond = or_(
                CompanyModel.name.ilike(raw_like),
                CompanyModel.normalized_name.ilike(norm_like),
            )
            base = base.where(cond)
            count_stmt = count_stmt.where(cond)

        total = int((await self.session.scalar(count_stmt)) or 0)
        rows = (
            await self.session.scalars(
                base.order_by(CompanyModel.name.asc()).offset(params.offset).limit(params.limit)
            )
        ).all()
        return [Company.model_validate(row) for row in rows], total

    async def update(self, company: Company) -> Company:
        model = await self.session.scalar(select(CompanyModel).where(CompanyModel.id == company.id))
        if model is None:
            raise NotFoundException("company", company.id)

        model.name = company.name
        model.normalized_name = company.normalized_name
        model.website_domain = company.website_domain
        model.careers_url = company.careers_url
        model.logo_url = company.logo_url
        model.notes = company.notes
        model.updated_at = datetime.now(UTC)

        await self.session.flush()
        await self.session.refresh(model)
        return Company.model_validate(model)

    async def delete(self, company_id: UUID) -> bool:
        stmt = delete(CompanyModel).where(CompanyModel.id == company_id)
        result = cast(CursorResult[Any], await self.session.execute(stmt))
        return (result.rowcount or 0) > 0

    async def add_alias(self, alias: CompanyAlias) -> CompanyAlias:
        model = CompanyAliasModel(
            id=alias.id,
            company_id=alias.company_id,
            alias=alias.alias,
            alias_normalized=alias.alias_normalized,
        )
        self.session.add(model)
        await self.session.flush()
        await self.session.refresh(model)
        return CompanyAlias.model_validate(model)

    async def delete_alias(self, company_id: UUID, alias_id: UUID) -> bool:
        stmt = delete(CompanyAliasModel).where(
            CompanyAliasModel.id == alias_id,
            CompanyAliasModel.company_id == company_id,
        )
        result = cast(CursorResult[Any], await self.session.execute(stmt))
        return (result.rowcount or 0) > 0

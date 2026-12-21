from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.companies.domain.repository.company_repository import CompanyRepository
from app.modules.companies.infrastructure.repositories.sqlalchemy_company_repository import (
    SqlAlchemyCompanyRepository,
)
from app.shared.infrastructure.database import get_db


def get_company_repository(
    session: Annotated[AsyncSession, Depends(get_db)],
) -> CompanyRepository:
    return SqlAlchemyCompanyRepository(session=session)

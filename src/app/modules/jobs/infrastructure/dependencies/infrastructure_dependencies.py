from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.jobs.domain.repository.job_repository import JobRepository
from app.modules.jobs.infrastructure.repositories.sqlalchemy_job_repository import (
    SqlAlchemyJobRepository,
)
from app.shared.infrastructure.database import get_db


def get_job_repository(
    session: Annotated[AsyncSession, Depends(get_db)],
) -> JobRepository:
    return SqlAlchemyJobRepository(session=session)

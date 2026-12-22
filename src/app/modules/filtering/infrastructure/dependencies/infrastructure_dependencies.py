from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.filtering.domain.repository.filter_repository import FilterRepository
from app.modules.filtering.domain.services.queue import FilteringQueue
from app.modules.filtering.infrastructure.queue import ProcrastinateFilteringQueue
from app.modules.filtering.infrastructure.repositories.sqlalchemy_filter_repository import (
    SqlAlchemyFilterRepository,
)
from app.shared.infrastructure.database import get_db


def get_filter_repository(
    session: Annotated[AsyncSession, Depends(get_db)],
) -> FilterRepository:
    return SqlAlchemyFilterRepository(session=session)


def get_filtering_queue(request: Request) -> FilteringQueue:
    return ProcrastinateFilteringQueue(request.app.state.procrastinate_app)

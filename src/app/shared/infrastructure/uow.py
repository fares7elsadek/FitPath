from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.shared.domain.uow import UnitOfWork
from app.shared.infrastructure.database import get_db


class SqlAlchemyUnitOfWork:
    """Thin Unit of Work around an SQLAlchemy AsyncSession."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def commit(self) -> None:
        await self._session.commit()

    async def rollback(self) -> None:
        await self._session.rollback()


def get_uow(
    session: Annotated[AsyncSession, Depends(get_db)],
) -> UnitOfWork:
    return SqlAlchemyUnitOfWork(session=session)

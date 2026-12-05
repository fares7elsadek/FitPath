from app.modules.auth.infrastructure.repositories.sqlalchemy_refreshtoken_repository import SqlAlchemyRefreshTokenRepository
from app.modules.auth.infrastructure.repositories.sqlalchemy_user_repository import SqlAlchemyUserRepository
from app.shared.infrastructure.database import get_db
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import Depends
from app.modules.auth.domain.repository.refreshtoken_repository import RefreshTokenRepository
from app.modules.auth.domain.repository.user_repository import UserRepository

def get_refresh_token_repository(
        session: AsyncSession = Depends(get_db)
) -> RefreshTokenRepository:
    return SqlAlchemyRefreshTokenRepository(session=session)


def get_user_repository(
        session: AsyncSession = Depends(get_db)
) -> UserRepository:
    return SqlAlchemyUserRepository(session=session)
from typing import Annotated

from fastapi import Depends

from app.config import Settings
from app.dependencies import get_app_settings, get_clock
from app.modules.auth.application.helpers.hash_service import HashService
from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.application.use_cases.get_current_user_usecase import (
    CurrentUserAction,
)
from app.modules.auth.application.use_cases.login_use_case import UserLogin
from app.modules.auth.application.use_cases.logout_use_case import UserLogout
from app.modules.auth.application.use_cases.refresh_token_use_case import (
    RefreshTokenAction,
)
from app.modules.auth.domain.repository.refreshtoken_repository import (
    RefreshTokenRepository,
)
from app.modules.auth.domain.repository.user_repository import UserRepository
from app.modules.auth.infrastructure.dependencies.infrastructure_dependencies import (
    get_refresh_token_repository,
    get_user_repository,
)
from app.shared.domain.clock import Clock
from app.shared.domain.uow import UnitOfWork
from app.shared.infrastructure.uow import get_uow


def get_jwt_service(
    settings: Annotated[Settings, Depends(get_app_settings)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> JwtService:
    return JwtService(settings=settings, clock=clock)


def get_hash_service() -> HashService:
    return HashService()


def get_login_usecase(
    refresh_token_repo: Annotated[RefreshTokenRepository, Depends(get_refresh_token_repository)],
    user_repo: Annotated[UserRepository, Depends(get_user_repository)],
    jwt_service: Annotated[JwtService, Depends(get_jwt_service)],
    hash_service: Annotated[HashService, Depends(get_hash_service)],
    uow: Annotated[UnitOfWork, Depends(get_uow)],
    settings: Annotated[Settings, Depends(get_app_settings)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> UserLogin:
    return UserLogin(
        jwt_service=jwt_service,
        user_repo=user_repo,
        refreshtoken_repo=refresh_token_repo,
        hash_service=hash_service,
        uow=uow,
        settings=settings,
        clock=clock,
    )


def get_refresh_token_usecase(
    refresh_token_repo: Annotated[RefreshTokenRepository, Depends(get_refresh_token_repository)],
    user_repo: Annotated[UserRepository, Depends(get_user_repository)],
    jwt_service: Annotated[JwtService, Depends(get_jwt_service)],
    hash_service: Annotated[HashService, Depends(get_hash_service)],
    uow: Annotated[UnitOfWork, Depends(get_uow)],
    settings: Annotated[Settings, Depends(get_app_settings)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> RefreshTokenAction:
    return RefreshTokenAction(
        jwt_service=jwt_service,
        user_repo=user_repo,
        refreshtoken_repo=refresh_token_repo,
        hash_service=hash_service,
        uow=uow,
        settings=settings,
        clock=clock,
    )


def get_current_user_usecase(
    user_repo: Annotated[UserRepository, Depends(get_user_repository)],
) -> CurrentUserAction:
    return CurrentUserAction(user_repo=user_repo)


def get_logout_usecase(
    refresh_token_repo: Annotated[RefreshTokenRepository, Depends(get_refresh_token_repository)],
    jwt_service: Annotated[JwtService, Depends(get_jwt_service)],
    uow: Annotated[UnitOfWork, Depends(get_uow)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> UserLogout:
    return UserLogout(
        refreshtoken_repo=refresh_token_repo,
        jwt_service=jwt_service,
        uow=uow,
        clock=clock,
    )

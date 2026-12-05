from fastapi import Depends
from app.config import get_settings, Settings
from app.modules.auth.application.helpers.jwt_service import JwtService
from app.modules.auth.application.helpers.hash_service import HashService
from app.modules.auth.infrastructure.dependencies.infrastructure_dependencies import (
    get_refresh_token_repository,
    get_user_repository
)
from app.modules.auth.domain.repository.refreshtoken_repository import RefreshTokenRepository
from app.modules.auth.domain.repository.user_repository import UserRepository
from app.modules.auth.application.use_cases.login_use_case import UserLogin
from app.modules.auth.application.use_cases.logout_use_case import UserLogout
from app.modules.auth.application.use_cases.refresh_token_use_case import RefreshTokenAction
from app.modules.auth.application.use_cases.get_current_user_usecase import CurrentUserAction

def get_jwt_service(
        settings: Settings = Depends(get_settings)
) -> JwtService :
    return JwtService(settings=settings)

def get_hash_service() -> HashService:
    return HashService()

def get_login_usecase(
    refresh_token_repo: RefreshTokenRepository = Depends(get_refresh_token_repository),
    user_repo: UserRepository = Depends(get_user_repository),
    jwt_service: JwtService = Depends(get_jwt_service),
    hash_service: HashService = Depends(get_hash_service),
    settings: Settings = Depends(get_settings)
) -> UserLogin:
    return UserLogin(
        jwt_service,user_repo,refresh_token_repo,hash_service,settings
    )

def get_refresh_token_usecase(
    refresh_token_repo: RefreshTokenRepository = Depends(get_refresh_token_repository),
    user_repo: UserRepository = Depends(get_user_repository),
    jwt_service: JwtService = Depends(get_jwt_service),
    hash_service: HashService = Depends(get_hash_service),
    settings: Settings = Depends(get_settings)
) -> RefreshTokenAction:
    return RefreshTokenAction(
        jwt_service,user_repo,refresh_token_repo,hash_service,settings
    )

def get_current_user_usecase(
    user_repo: UserRepository = Depends(get_user_repository),
) -> CurrentUserAction:
    return CurrentUserAction(user_repo)


def get_logout_usecase(
    refresh_token_repo: RefreshTokenRepository = Depends(get_refresh_token_repository),
) -> UserLogout:
    return UserLogout(refresh_token_repo)
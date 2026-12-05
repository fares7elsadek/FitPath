from typing import Annotated

from fastapi import APIRouter, Body, Depends

from app.dependencies import get_current_user
from app.modules.auth.api.schemas.auth_requests import (
    LoginRequest,
    LogoutRequest,
    RefreshTokenRequest,
)
from app.modules.auth.api.schemas.auth_responses import (
    CurrentUserResponse,
    LoginSuccessResponse,
    LogoutSuccessResponse,
    RefreshTokenSuccessResponse,
)
from app.modules.auth.application.dependencies.application_dependencies import (
    get_current_user_usecase,
    get_login_usecase,
    get_logout_usecase,
    get_refresh_token_usecase,
)
from app.modules.auth.application.use_cases.get_current_user_usecase import (
    CurrentUserAction,
)
from app.modules.auth.application.use_cases.login_use_case import UserLogin
from app.modules.auth.application.use_cases.logout_use_case import UserLogout
from app.modules.auth.application.use_cases.refresh_token_use_case import (
    RefreshTokenAction,
)
from app.shared.domain.current_user import CurrentUser

auth_router = APIRouter(
    prefix="/auth",
    tags=["auth"],
)


@auth_router.post(
    "/login",
    response_model=LoginSuccessResponse,
)
async def login(
    request: LoginRequest,
    usecase: Annotated[UserLogin, Depends(get_login_usecase)],
) -> LoginSuccessResponse:
    result = await usecase.execute(
        email=str(request.email),
        password=request.password,
    )
    return LoginSuccessResponse(
        user=CurrentUserResponse.model_validate(result.user),
        access_token=result.access_token,
        refresh_token=result.refresh_token,
        access_token_expires_at=result.access_token_exp,
        refresh_token_expires_at=result.refresh_token_exp,
    )


@auth_router.post(
    "/refresh",
    response_model=RefreshTokenSuccessResponse,
)
async def refresh(
    request: RefreshTokenRequest,
    usecase: Annotated[RefreshTokenAction, Depends(get_refresh_token_usecase)],
) -> RefreshTokenSuccessResponse:
    result = await usecase.execute(token=request.refresh_token)
    return RefreshTokenSuccessResponse(
        access_token=result.access_token,
        refresh_token=result.refresh_token,
        access_token_expires_at=result.access_token_exp,
        refresh_token_expires_at=result.refresh_token_exp,
    )


@auth_router.get(
    "/me",
    response_model=CurrentUserResponse,
)
async def me(
    usecase: Annotated[CurrentUserAction, Depends(get_current_user_usecase)],
    user: Annotated[CurrentUser, Depends(get_current_user)],
) -> CurrentUserResponse:
    result = await usecase.execute(user_id=user.user_id)
    return CurrentUserResponse.model_validate(result)


@auth_router.post(
    "/logout",
    response_model=LogoutSuccessResponse,
)
async def logout(
    usecase: Annotated[UserLogout, Depends(get_logout_usecase)],
    user: Annotated[CurrentUser, Depends(get_current_user)],
    request: Annotated[LogoutRequest | None, Body()] = None,
) -> LogoutSuccessResponse:
    refresh_token = request.refresh_token if request is not None else None
    await usecase.execute(user_id=user.user_id, refresh_token=refresh_token)
    return LogoutSuccessResponse()

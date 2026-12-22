from typing import Annotated

from fastapi import APIRouter, Body, Depends, Request, Response

from app.config import Settings
from app.dependencies import get_app_settings, get_current_user
from app.modules.auth.api.schemas.auth_requests import (
    LoginRequest,
    LogoutRequest,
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
from app.shared.domain.exceptions import UnauthorizedException

auth_router = APIRouter(
    prefix="/auth",
    tags=["auth"],
)


def _set_refresh_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        key=settings.refresh_cookie_name,
        value=token,
        max_age=settings.refresh_token_ttl_days * 24 * 60 * 60,
        httponly=True,
        secure=settings.refresh_cookie_is_secure(),
        samesite=settings.refresh_cookie_samesite,
        path=settings.refresh_cookie_path,
        domain=settings.refresh_cookie_domain,
    )


def _clear_refresh_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        key=settings.refresh_cookie_name,
        path=settings.refresh_cookie_path,
        domain=settings.refresh_cookie_domain,
        httponly=True,
        secure=settings.refresh_cookie_is_secure(),
        samesite=settings.refresh_cookie_samesite,
    )


@auth_router.post(
    "/login",
    response_model=LoginSuccessResponse,
)
async def login(
    body: LoginRequest,
    response: Response,
    usecase: Annotated[UserLogin, Depends(get_login_usecase)],
    settings: Annotated[Settings, Depends(get_app_settings)],
) -> LoginSuccessResponse:
    result = await usecase.execute(
        email=str(body.email),
        password=body.password,
    )
    _set_refresh_cookie(response, result.refresh_token, settings)
    return LoginSuccessResponse(
        user=CurrentUserResponse.model_validate(result.user),
        access_token=result.access_token,
        access_token_expires_at=result.access_token_exp,
    )


@auth_router.post(
    "/refresh",
    response_model=RefreshTokenSuccessResponse,
)
async def refresh(
    request: Request,
    response: Response,
    usecase: Annotated[RefreshTokenAction, Depends(get_refresh_token_usecase)],
    settings: Annotated[Settings, Depends(get_app_settings)],
) -> RefreshTokenSuccessResponse:
    refresh_token = request.cookies.get(settings.refresh_cookie_name)
    if not refresh_token:
        raise UnauthorizedException("Missing refresh token.")

    result = await usecase.execute(token=refresh_token)
    _set_refresh_cookie(response, result.refresh_token, settings)
    return RefreshTokenSuccessResponse(
        access_token=result.access_token,
        access_token_expires_at=result.access_token_exp,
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
    request: Request,
    response: Response,
    usecase: Annotated[UserLogout, Depends(get_logout_usecase)],
    user: Annotated[CurrentUser, Depends(get_current_user)],
    settings: Annotated[Settings, Depends(get_app_settings)],
    body: Annotated[LogoutRequest | None, Body()] = None,
) -> LogoutSuccessResponse:
    all_devices = body.all_devices if body is not None else False
    refresh_token = None if all_devices else request.cookies.get(settings.refresh_cookie_name)
    await usecase.execute(user_id=user.user_id, refresh_token=refresh_token)
    _clear_refresh_cookie(response, settings)
    return LogoutSuccessResponse()

from fastapi import APIRouter, Depends, status, Response, Request
from app.modules.auth.api.schemas.auth_requests import (
    LoginRequest
)
from app.modules.auth.api.schemas.auth_responses import (
    LoginSuccessResponse,
    CurrentUserResponse,
    RefreshTokenSuccessResponse,
    LogoutSuccessResponse,
)
from app.modules.auth.application.use_cases.login_use_case import UserLogin
from app.modules.auth.application.use_cases.logout_use_case import UserLogout
from app.modules.auth.application.use_cases.refresh_token_use_case import RefreshTokenAction
from app.modules.auth.application.use_cases.get_current_user_usecase import CurrentUserAction
from app.shared.domain.exceptions import ForbiddenException
from app.dependencies import get_current_user,CurrentUser

from app.modules.auth.application.dependencies.application_dependencies import (
    get_current_user_usecase,
    get_login_usecase,
    get_logout_usecase,
    get_refresh_token_usecase
)
from typing import Annotated

auth_router = APIRouter(
    prefix="/auth",
    tags=["auth"]
)

@auth_router.post(
    "/login",
    response_model=LoginSuccessResponse,
)
async def login(
    request: LoginRequest,
    response: Response,
    usecase: Annotated[UserLogin, Depends(get_login_usecase)],
):
    result = await usecase.execute(
        email=request.email,
        password=request.password,
    )

    response.set_cookie(
        key="refresh_token",
        value=result.refresh_token,
        httponly=True,
        secure=True,
        samesite="lax",
        expires=result.refresh_token_exp,
        path="/auth",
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
    request: Request,
    response: Response,
    usecase: Annotated[RefreshTokenAction, Depends(get_refresh_token_usecase)],
):
    token = request.cookies.get("refresh_token")
    if token is None:
        raise ForbiddenException("Refresh token does not exist.")
    
    result = await usecase.execute(token=token)

    response.set_cookie(
        key="refresh_token",
        value=result.refresh_token,
        httponly=True,
        secure=True,
        samesite="lax",
        expires=result.refresh_token_expires_at,
        path="/auth",
    )

    return LoginSuccessResponse(
        user=result.user,
        access_token=result.access_token,
        access_token_expires_at=result.access_token_expires_at,
    )


@auth_router.post(
    "/me",
    response_model=CurrentUserResponse,
)
async def me(
    usecase: Annotated[CurrentUserAction, Depends(get_current_user_usecase)],
    user: Annotated[CurrentUser, Depends(get_current_user)],
):
    result = await usecase.execute(user_id=user.user_id)
    return CurrentUserResponse.model_validate(result)


@auth_router.post(
    "/logout",
    response_model=LogoutSuccessResponse,
)
async def logout(
    response: Response,
    usecase: Annotated[UserLogout, Depends(get_logout_usecase)],
    user: Annotated[CurrentUser, Depends(get_current_user)],
):
    await usecase.execute(user_id=user.user_id)

    response.delete_cookie(
        key="refresh_token",
        path="/auth",
        httponly=True,
        secure=True,
        samesite="lax",
    )

    return LogoutSuccessResponse()
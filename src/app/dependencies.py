from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import Settings, get_settings
from app.modules.auth.application.helpers.jwt_service import JwtService
from app.shared.domain.clock import Clock, SystemClock
from app.shared.domain.current_user import CurrentUser
from app.shared.domain.exceptions import UnauthorizedException

bearer_scheme = HTTPBearer(auto_error=False)


def get_app_settings(request: Request) -> Settings:
    settings = getattr(request.app.state, "settings", None)
    if isinstance(settings, Settings):
        return settings
    return get_settings()


def get_clock(request: Request) -> Clock:
    clock = getattr(request.app.state, "clock", None)
    if clock is not None:
        return clock  # type: ignore[no-any-return]
    return SystemClock()


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    settings: Annotated[Settings, Depends(get_app_settings)],
    clock: Annotated[Clock, Depends(get_clock)],
) -> CurrentUser:
    if credentials is None or not credentials.credentials:
        raise UnauthorizedException()

    jwt_service = JwtService(settings=settings, clock=clock)
    return jwt_service.verify_access_token(credentials.credentials)


from typing import Annotated
from uuid import UUID

import jwt
from jwt.exceptions import InvalidTokenError

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import get_settings, Settings
from app.shared.domain.exceptions import UnauthorizedException
from app.shared.domain.current_user import CurrentUser


bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> CurrentUser:
    if credentials is None or not credentials.credentials:
        raise UnauthorizedException()

    token = credentials.credentials

    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            algorithms=[settings.jwt_algorithm],
            options={
                "require": ["exp", "sub"],
            },
        )

        if payload.get("type") != "access":
            raise UnauthorizedException()

        username = payload.get("username")
        raw_user_id = payload.get("sub")
        email = payload.get("email")

        if username is None or raw_user_id is None or email is None:
            raise UnauthorizedException()

        user_id = UUID(raw_user_id)

    except (InvalidTokenError, ValueError, TypeError, KeyError):
        raise UnauthorizedException()

    return CurrentUser(user_id=user_id, username=username, email=email)

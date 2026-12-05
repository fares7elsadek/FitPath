from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import jwt
from jwt.exceptions import InvalidTokenError

from app.config import Settings
from app.shared.domain.clock import Clock, SystemClock
from app.shared.domain.current_user import CurrentUser
from app.shared.domain.exceptions import UnauthorizedException


@dataclass(frozen=True, slots=True)
class IssuedToken:
    token: str
    expires_at: datetime


@dataclass(frozen=True, slots=True)
class RefreshTokenClaims:
    token_id: UUID
    user_id: UUID
    family_id: UUID


class JwtService:
    def __init__(self, settings: Settings, clock: Clock | None = None) -> None:
        self.settings = settings
        self.clock: Clock = clock or SystemClock()

    def create_access_token(
        self,
        user_id: UUID,
        username: str,
        email: str,
    ) -> IssuedToken:
        now = self.clock.now()
        exp = now + timedelta(minutes=self.settings.access_token_ttl_minutes)
        payload: dict[str, Any] = {
            "sub": str(user_id),
            "username": username,
            "email": email,
            "type": "access",
            "iat": int(now.timestamp()),
            "exp": int(exp.timestamp()),
            "jti": str(uuid4()),
        }
        encoded = jwt.encode(
            payload,
            self.settings.jwt_secret.get_secret_value(),
            algorithm=self.settings.jwt_algorithm,
        )
        return IssuedToken(token=encoded, expires_at=exp)

    def create_refresh_token(
        self,
        token_id: UUID,
        family_id: UUID,
        user_id: UUID,
    ) -> IssuedToken:
        now = self.clock.now()
        exp = now + timedelta(days=self.settings.refresh_token_ttl_days)
        payload: dict[str, Any] = {
            "sub": str(user_id),
            "token_id": str(token_id),
            "family_id": str(family_id),
            "type": "refresh",
            "iat": int(now.timestamp()),
            "exp": int(exp.timestamp()),
            "jti": str(token_id),
        }
        encoded = jwt.encode(
            payload,
            self.settings.jwt_secret.get_secret_value(),
            algorithm=self.settings.jwt_algorithm,
        )
        return IssuedToken(token=encoded, expires_at=exp)

    def _decode(self, token: str) -> dict[str, Any]:
        try:
            payload: dict[str, Any] = jwt.decode(
                token,
                self.settings.jwt_secret.get_secret_value(),
                algorithms=[self.settings.jwt_algorithm],
                options={
                    "require": ["exp", "sub"],
                    "verify_exp": False,
                },
            )
            exp_raw = payload.get("exp")
            if not isinstance(exp_raw, (int, float)):
                raise UnauthorizedException()
            if datetime.fromtimestamp(exp_raw, tz=UTC) <= self.clock.now():
                raise UnauthorizedException()
            return payload
        except UnauthorizedException:
            raise
        except (InvalidTokenError, ValueError, TypeError, KeyError, OverflowError) as exc:
            raise UnauthorizedException() from exc

    def verify_access_token(self, token: str) -> CurrentUser:
        payload = self._decode(token)
        if payload.get("type") != "access":
            raise UnauthorizedException()

        raw_user_id = payload.get("sub")
        username = payload.get("username")
        email = payload.get("email")

        if (
            not isinstance(raw_user_id, str)
            or not isinstance(username, str)
            or not isinstance(email, str)
        ):
            raise UnauthorizedException()

        try:
            user_id = UUID(raw_user_id)
        except ValueError as exc:
            raise UnauthorizedException() from exc

        return CurrentUser(user_id=user_id, username=username, email=email)

    def verify_refresh_token(self, token: str) -> RefreshTokenClaims:
        payload = self._decode(token)
        if payload.get("type") != "refresh":
            raise UnauthorizedException()

        raw_user_id = payload.get("sub")
        raw_token_id = payload.get("token_id")
        raw_family_id = payload.get("family_id")

        if (
            not isinstance(raw_user_id, str)
            or not isinstance(raw_token_id, str)
            or not isinstance(raw_family_id, str)
        ):
            raise UnauthorizedException()

        try:
            return RefreshTokenClaims(
                token_id=UUID(raw_token_id),
                user_id=UUID(raw_user_id),
                family_id=UUID(raw_family_id),
            )
        except ValueError as exc:
            raise UnauthorizedException() from exc

from uuid import UUID
import jwt
from app.config import Settings
from datetime import timedelta, datetime, UTC
from app.shared.domain.exceptions import UnauthorizedException
from jwt.exceptions import InvalidTokenError


class JwtService:

    def __init__(self, settings: Settings):
        self.settings = settings

    def create_access_token(self, userId: UUID, username: str, email: str) -> str:
        to_encode = {
            "sub": str(userId),
            "userId": str(userId),
            "username": username,
            "email": email,
            "type": "access",
        }

        exp_in_minutes = self.settings.access_token_ttl_minutes

        exp = datetime.now(tz=UTC) + timedelta(minutes=exp_in_minutes)

        to_encode.update({"exp": exp})
        encoded_jwt = jwt.encode(
            to_encode,
            self.settings.jwt_secret.get_secret_value(),
            algorithm=self.settings.jwt_algorithm,
        )

        return encoded_jwt

    def create_refresh_token(self, tokenId: UUID, userId: UUID, username: str, email: str) -> str:
        to_encode = {
            "sub": str(userId),
            "userId": str(userId),
            "username": username,
            "email": email,
            "token_id": str(tokenId),
            "type": "refresh",
        }

        exp_in_days = self.settings.refresh_token_ttl_days

        exp = datetime.now(tz=UTC) + timedelta(days=exp_in_days)

        to_encode.update({"exp": exp})
        encoded_jwt = jwt.encode(
            to_encode,
            self.settings.jwt_secret.get_secret_value(),
            algorithm=self.settings.jwt_algorithm,
        )

        return encoded_jwt

    def verify(self, token: str) -> UUID:
        try:
            payload = jwt.decode(
                token,
                self.settings.jwt_secret.get_secret_value(),
                algorithms=[self.settings.jwt_algorithm],
                options={
                    "require": ["exp", "sub"],
                },
            )

            if payload.get("type") != "refresh":
                raise UnauthorizedException()

            token_id = payload.get("token_id")
            if token_id is None:
                raise UnauthorizedException()

            return UUID(token_id)

        except (InvalidTokenError, ValueError, TypeError, KeyError):
            raise UnauthorizedException()
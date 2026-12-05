
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr


class CurrentUserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    firstname: str
    lastname: str
    email: EmailStr
    username: str


class TokenResponse(BaseModel):
    token_type: Literal["bearer"] = "bearer"

    access_token: str
    refresh_token: str

    access_token_expires_at: datetime
    refresh_token_expires_at: datetime


class LoginSuccessResponse(TokenResponse):
    user: CurrentUserResponse


class RefreshTokenSuccessResponse(TokenResponse):
    pass


class CurrentUserSuccessResponse(BaseModel):
    user: CurrentUserResponse


class LogoutSuccessResponse(BaseModel):
    message: str = "Successfully logged out"

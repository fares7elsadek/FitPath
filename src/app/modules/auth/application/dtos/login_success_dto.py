from datetime import datetime

from pydantic import BaseModel

from app.modules.auth.application.dtos.current_user_response_dto import (
    CurrentUserResponse,
)


class LoginSuccessResponse(BaseModel):
    user: CurrentUserResponse
    access_token: str
    refresh_token: str
    access_token_exp: datetime
    refresh_token_exp: datetime

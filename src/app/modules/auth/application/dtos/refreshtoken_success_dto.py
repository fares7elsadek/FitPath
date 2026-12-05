from datetime import datetime

from pydantic import BaseModel


class RefreshTokenSuccessResponse(BaseModel):
    access_token: str
    refresh_token: str
    access_token_exp: datetime
    refresh_token_exp: datetime

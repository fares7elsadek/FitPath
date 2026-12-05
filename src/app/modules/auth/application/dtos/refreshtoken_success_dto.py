from datetime import datetime
from uuid import UUID
from pydantic import BaseModel


class RefreshTokenSuccessResponse(BaseModel):
    user_id: UUID
    email: str
    refresh_token: str
    refresh_token_exp: datetime
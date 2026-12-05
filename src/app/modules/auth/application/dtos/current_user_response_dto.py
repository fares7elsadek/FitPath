from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr


class CurrentUserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    firstname: str
    lastname: str
    email: EmailStr
    username: str

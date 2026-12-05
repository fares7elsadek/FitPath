from uuid import UUID
from pydantic import AliasChoices, BaseModel, ConfigDict, EmailStr, Field


class CurrentUserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: UUID = Field(validation_alias=AliasChoices("id", "uid"))
    firstname: str
    lastname: str
    email: EmailStr
    username: str

   

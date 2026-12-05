
from pydantic import BaseModel, Field, EmailStr, ConfigDict
from uuid import UUID, uuid4
from datetime import datetime


class User(BaseModel):
    model_config = ConfigDict(
        populate_by_name=True,
        from_attributes=True,
        str_strip_whitespace=True,
        extra="forbid",
    )

    uid: UUID = Field(
        default_factory=uuid4,
        alias="id",
        description="Unique identifier of the user",
    )

    firstname: str = Field(
        min_length=2,
        max_length=50,
    )

    lastname: str = Field(
        min_length=2,
        max_length=50,
    )

    email: EmailStr

    username: str = Field(
        min_length=3,
        max_length=30,
        pattern=r"^[a-zA-Z0-9_]+$",
    )

    password_hash: str = Field(
        min_length=8,
        max_length=255,
    )

    is_active: bool = True

    failed_login_count: int = 0

    locked_until: datetime | None = None

    last_login_at: datetime | None = None

    created_at: datetime
    updated_at: datetime

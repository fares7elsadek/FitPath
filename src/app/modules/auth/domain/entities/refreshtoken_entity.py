from datetime import datetime, UTC
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field


class RefreshToken(BaseModel):
    model_config = ConfigDict(
        populate_by_name=True,
        from_attributes=True,
        extra="forbid",
    )

    uid: UUID = Field(alias="id", default_factory=uuid4)

    token_hash: str = Field(
        min_length=64,
        max_length=128,
        repr=False,
    )

    user_id: UUID

    expires_at: datetime

    revoked_at: datetime | None = None

    created_at: datetime = Field(
        default_factory=lambda: datetime.now(UTC)
    )

    
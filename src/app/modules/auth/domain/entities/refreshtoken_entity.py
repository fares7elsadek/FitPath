from datetime import UTC, datetime
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field


class RefreshToken(BaseModel):
    model_config = ConfigDict(
        from_attributes=True,
        extra="forbid",
    )

    id: UUID = Field(default_factory=uuid4)
    family_id: UUID = Field(default_factory=uuid4)
    token_hash: str = Field(min_length=64, max_length=64, repr=False)
    user_id: UUID
    expires_at: datetime
    revoked_at: datetime | None = None
    replaced_by_id: UUID | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))

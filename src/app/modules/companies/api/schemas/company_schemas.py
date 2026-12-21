from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class CreateCompanyRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    website_domain: str | None = Field(default=None, max_length=255)
    careers_url: str | None = None
    logo_url: str | None = Field(default=None, max_length=2048)
    notes: str | None = None


class UpdateCompanyRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    website_domain: str | None = Field(default=None, max_length=255)
    careers_url: str | None = None
    logo_url: str | None = Field(default=None, max_length=2048)
    notes: str | None = None


class CreateAliasRequest(BaseModel):
    alias: str = Field(min_length=1, max_length=200)


class CompanyAliasResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    company_id: UUID
    alias: str
    alias_normalized: str


class CompanyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    normalized_name: str
    website_domain: str | None
    careers_url: str | None
    logo_url: str | None
    notes: str | None
    aliases: list[CompanyAliasResponse] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime

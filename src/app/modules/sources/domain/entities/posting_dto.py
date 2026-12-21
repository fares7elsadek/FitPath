from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class WorkMode(StrEnum):
    REMOTE = "remote"
    HYBRID = "hybrid"
    ONSITE = "onsite"


class EmploymentType(StrEnum):
    FULL_TIME = "full_time"
    PART_TIME = "part_time"
    CONTRACT = "contract"
    INTERNSHIP = "internship"
    TEMPORARY = "temporary"


class RawLocation(BaseModel):
    raw: str
    is_remote: bool = False


class SalaryRange(BaseModel):
    min_amount: Decimal | None = None
    max_amount: Decimal | None = None
    currency: str | None = None
    interval: str | None = None  # e.g. "yearly", "hourly", "monthly"


class RawPosting(BaseModel):
    external_id: str
    url: str
    title: str
    payload: dict[str, Any]


class NormalizedPosting(BaseModel):
    external_id: str
    title: str
    company_name: str | None = None
    locations: list[RawLocation] = Field(default_factory=list)
    employment_type: EmploymentType | None = None
    work_mode: WorkMode | None = None
    description_html: str | None = None
    description_text: str = ""
    salary: SalaryRange | None = None
    published_at: datetime | None = None
    posting_url: str
    apply_url: str
    requisition_id: str | None = None
    department: str | None = None

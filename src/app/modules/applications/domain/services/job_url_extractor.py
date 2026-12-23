from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True, slots=True)
class ExtractedJobUrlData:
    fetched: bool
    partial: bool
    source_method: str  # "ats_api" | "json_ld" | "html_meta" | "failed"
    job_url: str
    company_name: str | None = None
    job_title: str | None = None
    location_summary: str | None = None
    work_mode: str | None = None
    job_description: str = ""
    warning: str | None = None


class JobUrlExtractor(Protocol):
    async def extract(self, url: str) -> ExtractedJobUrlData: ...

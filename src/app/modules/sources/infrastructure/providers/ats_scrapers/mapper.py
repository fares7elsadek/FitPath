"""Mapping helpers from ats-scrapers Job models & exceptions to FitPath DTOs."""

from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
import hashlib
import math
import re
from typing import Any

from ats_scrapers.exceptions import ATSScrapersError, CompanyNotFoundError
from ats_scrapers.fetch import MalformedJSONError, RetryExhaustedError
from ats_scrapers.models import Job as AtsJob

from app.modules.sources.domain.entities.posting_dto import (
    EmploymentType,
    NormalizedPosting,
    RawLocation,
    RawPosting,
    SalaryRange,
    WorkMode,
)
from app.modules.sources.domain.providers.base import (
    ProviderError,
    ProviderHttpError,
    ProviderPayloadError,
)
from app.modules.sources.infrastructure.providers.html_utils import html_to_text
from app.modules.sources.infrastructure.providers.parsing_utils import map_employment_type

_HTML_TAG_RE = re.compile(
    r"</?(?:p|br|div|ul|ol|li|strong|b|em|i|h[1-6]|span|a|section|article|table|tr|td|th)\b[^>]*>",
    re.IGNORECASE,
)

_EMPLOYMENT_TYPE_MAP: dict[str, EmploymentType] = {
    "FULL_TIME": EmploymentType.FULL_TIME,
    "PART_TIME": EmploymentType.PART_TIME,
    "CONTRACT": EmploymentType.CONTRACT,
    "INTERN": EmploymentType.INTERNSHIP,
    "TEMPORARY": EmploymentType.TEMPORARY,
}

_WORKPLACE_TYPE_MAP: dict[str, WorkMode] = {
    "remote": WorkMode.REMOTE,
    "hybrid": WorkMode.HYBRID,
    "onsite": WorkMode.ONSITE,
}

_SALARY_PERIOD_MAP: dict[str, str] = {
    "YEAR": "yearly",
    "MONTH": "monthly",
    "WEEK": "weekly",
    "DAY": "daily",
    "HOUR": "hourly",
}

_MAX_DECIMAL_MAGNITUDE = 10**11  # Fits NUMERIC(14, 2) with ample margin


def bound_external_id(candidate: str) -> str:
    """Return a non-empty external_id bounded to FitPath's VARCHAR(255) column."""
    cleaned = candidate.strip()
    if len(cleaned) <= 255:
        return cleaned
    return hashlib.sha256(cleaned.encode("utf-8")).hexdigest()


def _truncate(value: str | None, max_len: int) -> str | None:
    if not value:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    return cleaned[:max_len]


def _coerce_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _to_safe_decimal(value: float | None) -> Decimal | None:
    if value is None or not math.isfinite(value):
        return None
    if abs(value) >= _MAX_DECIMAL_MAGNITUDE:
        return None
    try:
        return Decimal(str(round(value, 2)))
    except InvalidOperation:
        return None


def _extract_work_mode(job: AtsJob) -> WorkMode | None:
    if job.workplace_type:
        mapped = _WORKPLACE_TYPE_MAP.get(job.workplace_type)
        if mapped is not None:
            return mapped
    if job.is_remote is True:
        return WorkMode.REMOTE
    if job.is_remote is False:
        return WorkMode.ONSITE
    return None


def _extract_locations(job: AtsJob, work_mode: WorkMode | None) -> list[RawLocation]:
    results: list[RawLocation] = []
    seen: set[str] = set()

    def _add(label: str, *, is_remote: bool) -> None:
        cleaned = label.strip()
        if not cleaned:
            return
        key = cleaned.lower()
        if key in seen:
            return
        seen.add(key)
        results.append(RawLocation(raw=cleaned, is_remote=bool(is_remote or "remote" in key)))

    if job.locations:
        for place in job.locations:
            label = place.label.strip()
            if not label:
                continue
            if place.country_iso and place.country_iso.lower() not in label.lower():
                parts = [p for p in (place.city, place.region, place.country_iso) if p]
                # Preserve original label while ensuring ISO country hint is visible if needed
                if parts and "," not in label:
                    label = f"{label}, {place.country_iso}"
            _add(
                label,
                is_remote=bool(work_mode == WorkMode.REMOTE or job.is_remote is True),
            )
    elif job.location and job.location.strip():
        _add(
            job.location,
            is_remote=bool(work_mode == WorkMode.REMOTE or job.is_remote is True),
        )

    if not results and (work_mode == WorkMode.REMOTE or job.is_remote is True):
        _add("Remote", is_remote=True)

    return results


def _extract_salary(job: AtsJob) -> SalaryRange | None:
    min_amount = _to_safe_decimal(job.salary_min)
    max_amount = _to_safe_decimal(job.salary_max)
    if min_amount is None and max_amount is None:
        return None
    currency = _truncate(job.salary_currency, 10)
    if currency:
        currency = currency.upper()
    interval = _SALARY_PERIOD_MAP.get(job.salary_period) if job.salary_period else None
    return SalaryRange(
        min_amount=min_amount,
        max_amount=max_amount,
        currency=currency,
        interval=interval,
    )


def _extract_employment_type(job: AtsJob) -> EmploymentType | None:
    if job.employment_type:
        mapped = _EMPLOYMENT_TYPE_MAP.get(job.employment_type)
        if mapped is not None:
            return mapped
    return map_employment_type(job.commitment)


def _extract_descriptions(raw_desc: str | None) -> tuple[str | None, str]:
    if not raw_desc or not raw_desc.strip():
        return None, ""
    has_html = bool(_HTML_TAG_RE.search(raw_desc))
    text = html_to_text(raw_desc)
    return (raw_desc.strip() if has_html else None), text


def resolve_external_id(job: AtsJob) -> str:
    raw_id = (job.ats_id or "").strip() or (job.global_id or "").strip() or str(job.url)
    return bound_external_id(raw_id)


def map_ats_job_to_raw_posting(job: AtsJob) -> RawPosting:
    """Wrap an ats-scrapers Job into FitPath's RawPosting envelope.

    Stores a compact JSON payload (excluding large description text from ``raw_payload``
    while keeping normalized fields in ``_normalized_job`` for ``normalize()``).
    """
    external_id = resolve_external_id(job)
    url = str(job.url)
    title = (job.title or "").strip()[:500]

    # Exclude full description from stored raw_payload to avoid duplicating 25KB text in JSONB;
    # keep all structured fields so normalize() can reconstruct NormalizedPosting cleanly.
    compact: dict[str, Any] = job.model_dump(mode="json", exclude={"description"}, exclude_none=True)
    if job.description:
        compact["_description"] = job.description
    return RawPosting(
        external_id=external_id,
        url=url,
        title=title,
        payload=compact,
    )


def map_ats_job_to_normalized_posting(job: AtsJob, *, external_id: str | None = None) -> NormalizedPosting:
    """Convert an ats-scrapers Job directly into FitPath's NormalizedPosting DTO."""
    ext_id = external_id or resolve_external_id(job)
    title = (job.title or "").strip()[:500]
    work_mode = _extract_work_mode(job)
    locations = _extract_locations(job, work_mode)
    description_html, description_text = _extract_descriptions(job.description)
    posting_url = str(job.url)
    apply_url = str(job.apply_url) if job.apply_url else posting_url
    published_at = _coerce_utc(job.posted_at or job.source_created_at or job.source_updated_at)
    department = _truncate(job.department or job.team or job.job_category, 255)
    requisition_id = _truncate(job.requisition_id, 255)
    company_name = _truncate(job.company, 200)

    return NormalizedPosting(
        external_id=ext_id,
        title=title,
        company_name=company_name,
        locations=locations,
        employment_type=_extract_employment_type(job),
        work_mode=work_mode,
        description_html=description_html,
        description_text=description_text,
        salary=_extract_salary(job),
        published_at=published_at,
        posting_url=posting_url,
        apply_url=apply_url,
        requisition_id=requisition_id,
        department=department,
    )


def map_raw_payload_to_normalized_posting(raw: RawPosting) -> NormalizedPosting:
    """Reconstruct NormalizedPosting from a RawPosting emitted by AtsScrapersProvider."""
    payload = dict(raw.payload)
    description = payload.pop("_description", None)
    if isinstance(description, str):
        payload["description"] = description
    try:
        job = AtsJob.model_validate(payload)
    except Exception as exc:
        raise ProviderPayloadError(
            f"Invalid ats-scrapers payload for posting '{raw.external_id}': {exc}"
        ) from exc
    return map_ats_job_to_normalized_posting(job, external_id=raw.external_id)


def map_ats_exception(exc: Exception, *, label: str) -> ProviderError:
    """Translate ats-scrapers exceptions into FitPath's ProviderError hierarchy."""
    if isinstance(exc, ProviderError):
        return exc
    if isinstance(exc, CompanyNotFoundError):
        return ProviderHttpError(f"{label}: {exc}", status_code=404)
    if isinstance(exc, MalformedJSONError):
        return ProviderPayloadError(f"{label}: {exc}")
    if isinstance(exc, RetryExhaustedError):
        return ProviderHttpError(f"{label}: {exc}", status_code=503)
    if isinstance(exc, TimeoutError):
        return ProviderError(f"{label}: scan timed out")
    if isinstance(exc, ATSScrapersError):
        return ProviderError(f"{label}: {exc}")
    return ProviderError(f"{label}: unexpected scraper error ({type(exc).__name__}): {exc}")

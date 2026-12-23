from collections.abc import AsyncIterator
from decimal import Decimal
from typing import Any, ClassVar

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.modules.sources.domain.entities.posting_dto import (
    NormalizedPosting,
    RawLocation,
    RawPosting,
    SalaryRange,
    WorkMode,
)
from app.modules.sources.domain.entities.source_entity import ProviderKind
from app.modules.sources.domain.providers.base import (
    ProviderContext,
    ProviderHttpError,
    ProviderPayloadError,
)
from app.modules.sources.domain.providers.registry import register_provider
from app.modules.sources.infrastructure.providers.html_utils import html_to_text
from app.modules.sources.infrastructure.providers.parsing_utils import (
    map_employment_type,
    map_work_mode,
    parse_flexible_datetime,
)


class WorkableConfig(BaseModel):
    account_slug: str = Field(min_length=1, max_length=200, pattern=r"^[a-zA-Z0-9._-]+$")


class _WorkableLocation(BaseModel):
    model_config = ConfigDict(extra="ignore")
    country: str | None = None
    country_code: str | None = None
    region: str | None = None
    city: str | None = None
    location_str: str | None = None
    telecommuting: bool | None = None
    hidden: bool = False


class _WorkableSalary(BaseModel):
    model_config = ConfigDict(extra="ignore")
    min: Decimal | None = None
    max: Decimal | None = None
    currency: str | None = None
    interval: str | None = None
    period: str | None = None


class _WorkableJob(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: int | str | None = None
    shortcode: str | None = None
    code: str | None = None
    title: str
    full_title: str | None = None
    department: str | list[str] | None = None
    employment_type: str | None = None
    workplace_type: str | None = None
    telecommuting: bool | None = None
    country: str | None = None
    country_code: str | None = None
    state: str | None = None
    city: str | None = None
    location: _WorkableLocation | None = None
    locations: list[_WorkableLocation] = Field(default_factory=list)
    url: str | None = None
    shortlink: str | None = None
    application_url: str | None = None
    description: str | None = None
    full_description: str | None = None
    requirements: str | None = None
    benefits: str | None = None
    salary: _WorkableSalary | None = None
    published_on: str | None = None
    created_at: str | None = None


class _WorkableBoardResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str | None = None
    jobs: list[dict[str, Any]]


def _format_workable_location(loc: _WorkableLocation) -> str:
    if loc.location_str and loc.location_str.strip():
        return loc.location_str.strip()
    parts = [
        p.strip()
        for p in (loc.city, loc.region, loc.country or loc.country_code)
        if p and p.strip()
    ]
    return ", ".join(parts)


def _extract_workable_locations(job: _WorkableJob) -> list[RawLocation]:
    locations: list[RawLocation] = []
    seen: set[str] = set()

    def _add(raw_str: str, is_remote: bool) -> None:
        cleaned = raw_str.strip()
        if not cleaned:
            return
        key = cleaned.lower()
        if key in seen:
            return
        seen.add(key)
        locations.append(RawLocation(raw=cleaned, is_remote=bool(is_remote or "remote" in key)))

    visible_locs = [loc for loc in job.locations if not loc.hidden]
    if visible_locs:
        for loc in visible_locs:
            formatted = _format_workable_location(loc)
            if formatted:
                _add(formatted, bool(loc.telecommuting or job.telecommuting))
    elif job.location is not None and not job.location.hidden:
        formatted = _format_workable_location(job.location)
        if formatted:
            _add(formatted, bool(job.location.telecommuting or job.telecommuting))
    else:
        flat_parts = [
            p.strip()
            for p in (job.city, job.state, job.country or job.country_code)
            if p and p.strip()
        ]
        if flat_parts:
            _add(", ".join(flat_parts), bool(job.telecommuting))

    if not locations and job.telecommuting is True:
        _add("Remote", True)

    return locations


def _extract_workable_department(dept: str | list[str] | None) -> str | None:
    if isinstance(dept, str):
        return dept.strip() or None
    if isinstance(dept, list):
        return next((d.strip() for d in dept if isinstance(d, str) and d.strip()), None)
    return None


@register_provider
class WorkableProvider:
    kind: ClassVar[ProviderKind] = ProviderKind.WORKABLE
    config_model: ClassVar[type[BaseModel]] = WorkableConfig

    BASE_URL = "https://apply.workable.com/api/v1/widget/accounts"

    def build_provider_key(self, config: BaseModel) -> str:
        assert isinstance(config, WorkableConfig)
        return config.account_slug.lower()

    async def list_postings(
        self,
        config: BaseModel,
        ctx: ProviderContext,
    ) -> AsyncIterator[RawPosting]:
        assert isinstance(config, WorkableConfig)
        url = f"{self.BASE_URL}/{config.account_slug}"
        response = await ctx.get(url, params={"details": "true"})

        if response.status_code != 200:
            raise ProviderHttpError(
                f"Workable returned HTTP {response.status_code} for account '{config.account_slug}'.",
                status_code=response.status_code,
            )

        try:
            data = response.json()
            board = _WorkableBoardResponse.model_validate(data)
        except (ValueError, ValidationError) as exc:
            raise ProviderPayloadError(
                f"Invalid Workable payload for account '{config.account_slug}': {exc}"
            ) from exc

        seen_ids: set[str] = set()
        for item in board.jobs:
            try:
                job = _WorkableJob.model_validate(item)
            except ValidationError as exc:
                raise ProviderPayloadError(
                    f"Invalid Workable job item in account '{config.account_slug}': {exc}"
                ) from exc

            ext_id = (
                job.shortcode.strip()
                if job.shortcode and job.shortcode.strip()
                else (str(job.id).strip() if job.id is not None else "")
            )
            if not ext_id:
                raise ProviderPayloadError(
                    f"Workable job item missing both 'shortcode' and 'id' in account '{config.account_slug}'."
                )

            if ext_id in seen_ids:
                continue
            seen_ids.add(ext_id)

            posting_url = (
                (job.url or "").strip()
                or (job.shortlink or "").strip()
                or f"https://apply.workable.com/{config.account_slug}/j/{ext_id}/"
            )
            enriched_payload = dict(item)
            enriched_payload.setdefault("_account_slug", config.account_slug)
            if board.name and board.name.strip():
                enriched_payload.setdefault("_company_name", board.name.strip())

            yield RawPosting(
                external_id=ext_id,
                url=posting_url,
                title=job.title.strip(),
                payload=enriched_payload,
            )

    def normalize(self, raw: RawPosting) -> NormalizedPosting:
        try:
            job = _WorkableJob.model_validate(raw.payload)
        except ValidationError as exc:
            raise ProviderPayloadError(f"Invalid Workable raw payload: {exc}") from exc

        account_slug = str(raw.payload.get("_account_slug") or "").strip()
        company_name_raw = raw.payload.get("_company_name")
        company_name = (
            str(company_name_raw).strip()
            if isinstance(company_name_raw, str) and company_name_raw.strip()
            else None
        )

        locations = _extract_workable_locations(job)

        work_mode = map_work_mode(job.workplace_type)
        if work_mode is None and job.telecommuting is True:
            work_mode = WorkMode.REMOTE

        html_parts: list[str] = []
        primary_html = job.full_description or job.description
        if primary_html and primary_html.strip():
            html_parts.append(primary_html.strip())
        if job.requirements and job.requirements.strip():
            html_parts.append(f"<h3>Requirements</h3>\n{job.requirements.strip()}")
        if job.benefits and job.benefits.strip():
            html_parts.append(f"<h3>Benefits</h3>\n{job.benefits.strip()}")

        description_html = "\n".join(html_parts) if html_parts else None
        description_text = html_to_text(description_html)

        salary: SalaryRange | None = None
        if job.salary and (job.salary.min is not None or job.salary.max is not None):
            salary = SalaryRange(
                min_amount=job.salary.min,
                max_amount=job.salary.max,
                currency=job.salary.currency,
                interval=job.salary.interval or job.salary.period,
            )

        posting_url = (job.url or "").strip() or (job.shortlink or "").strip() or raw.url
        apply_url = (job.application_url or "").strip()
        if not apply_url:
            if job.shortcode and account_slug:
                apply_url = (
                    f"https://apply.workable.com/{account_slug}/j/{job.shortcode.strip()}/apply/"
                )
            else:
                apply_url = posting_url

        published_at = parse_flexible_datetime(job.published_on) or parse_flexible_datetime(
            job.created_at
        )

        return NormalizedPosting(
            external_id=raw.external_id,
            title=job.title.strip(),
            company_name=company_name,
            locations=locations,
            employment_type=map_employment_type(job.employment_type),
            work_mode=work_mode,
            description_html=description_html,
            description_text=description_text,
            salary=salary,
            published_at=published_at,
            posting_url=posting_url,
            apply_url=apply_url,
            requisition_id=job.code.strip() if job.code and job.code.strip() else None,
            department=_extract_workable_department(job.department),
        )

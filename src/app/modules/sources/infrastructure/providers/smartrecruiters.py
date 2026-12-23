from collections.abc import AsyncIterator
import logging
from typing import Any, ClassVar

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.modules.sources.domain.entities.posting_dto import (
    NormalizedPosting,
    RawLocation,
    RawPosting,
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
    parse_flexible_datetime,
)

logger = logging.getLogger(__name__)

_ORDERED_AD_SECTIONS = (
    "companyDescription",
    "jobDescription",
    "qualifications",
    "additionalInformation",
)


class SmartRecruitersConfig(BaseModel):
    company_identifier: str = Field(
        min_length=1,
        max_length=200,
        pattern=r"^[a-zA-Z0-9._-]+$",
    )
    fetch_details: bool = True


class _SRNamedItem(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str | int | None = None
    label: str | None = None


class _SRCompany(BaseModel):
    model_config = ConfigDict(extra="ignore")
    identifier: str | int | None = None
    name: str | None = None


class _SRLocation(BaseModel):
    model_config = ConfigDict(extra="ignore")
    city: str | None = None
    region: str | None = None
    country: str | None = None
    fullLocation: str | None = None
    remote: bool | None = None
    hybrid: bool | None = None


class _SRJobAdSection(BaseModel):
    model_config = ConfigDict(extra="ignore")
    title: str | None = None
    text: str | None = None


class _SRJobAd(BaseModel):
    model_config = ConfigDict(extra="ignore")
    sections: dict[str, _SRJobAdSection | None] = Field(default_factory=dict)


class _SRPosting(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str | int
    name: str | None = None
    title: str | None = None
    refNumber: str | int | None = None
    releasedDate: str | None = None
    company: _SRCompany | None = None
    department: _SRNamedItem | None = None
    function: _SRNamedItem | None = None
    typeOfEmployment: _SRNamedItem | None = None
    positionType: _SRNamedItem | None = None
    location: _SRLocation | None = None
    jobAd: _SRJobAd | None = None
    postingUrl: str | None = None
    applyUrl: str | None = None


class _SRListResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")
    limit: int | None = None
    offset: int | None = None
    totalFound: int | None = None
    content: list[dict[str, Any]]


def _format_sr_country(raw_country: str | None) -> str | None:
    if not raw_country or not raw_country.strip():
        return None
    cleaned = raw_country.strip()
    if len(cleaned) == 2 and cleaned.isalpha():
        return cleaned.upper()
    return cleaned


def _build_sr_description_html(job_ad: _SRJobAd | None) -> str | None:
    if job_ad is None or not job_ad.sections:
        return None

    ordered_keys = [k for k in _ORDERED_AD_SECTIONS if k in job_ad.sections]
    remaining_keys = [k for k in job_ad.sections if k not in _ORDERED_AD_SECTIONS]

    parts: list[str] = []
    for key in [*ordered_keys, *remaining_keys]:
        section = job_ad.sections[key]
        if section is None:
            continue
        body = (section.text or "").strip()
        if not body:
            continue
        heading = (section.title or "").strip()
        if heading:
            parts.append(f"<h3>{heading}</h3>\n{body}")
        else:
            parts.append(body)

    return "\n".join(parts) if parts else None


@register_provider
class SmartRecruitersProvider:
    kind: ClassVar[ProviderKind] = ProviderKind.SMARTRECRUITERS
    config_model: ClassVar[type[BaseModel]] = SmartRecruitersConfig

    BASE_URL = "https://api.smartrecruiters.com/v1/companies"
    PAGE_LIMIT = 100

    def build_provider_key(self, config: BaseModel) -> str:
        assert isinstance(config, SmartRecruitersConfig)
        return config.company_identifier.lower()

    async def list_postings(
        self,
        config: BaseModel,
        ctx: ProviderContext,
    ) -> AsyncIterator[RawPosting]:
        assert isinstance(config, SmartRecruitersConfig)
        list_url = f"{self.BASE_URL}/{config.company_identifier}/postings"
        offset = 0
        seen_ids: set[str] = set()

        while True:
            response = await ctx.get(
                list_url,
                params={"limit": self.PAGE_LIMIT, "offset": offset},
            )
            if response.status_code != 200:
                raise ProviderHttpError(
                    f"SmartRecruiters returned HTTP {response.status_code} for company '{config.company_identifier}'.",
                    status_code=response.status_code,
                )

            try:
                data = response.json()
                page = _SRListResponse.model_validate(data)
            except (ValueError, ValidationError) as exc:
                raise ProviderPayloadError(
                    f"Invalid SmartRecruiters list payload for company '{config.company_identifier}': {exc}"
                ) from exc

            if not page.content:
                break

            new_in_page = 0
            for item in page.content:
                try:
                    summary = _SRPosting.model_validate(item)
                except ValidationError as exc:
                    raise ProviderPayloadError(
                        f"Invalid SmartRecruiters posting item for company '{config.company_identifier}': {exc}"
                    ) from exc

                ext_id = str(summary.id).strip()
                if not ext_id or ext_id in seen_ids:
                    continue
                seen_ids.add(ext_id)
                new_in_page += 1

                merged: dict[str, Any] = dict(item)
                if config.fetch_details and "jobAd" not in item:
                    detail_url = f"{list_url}/{ext_id}"
                    detail_resp = await ctx.get(detail_url)
                    if detail_resp.status_code == 404:
                        logger.warning(
                            "SmartRecruiters posting %s for company '%s' returned 404 during detail fetch; skipping.",
                            ext_id,
                            config.company_identifier,
                        )
                        continue
                    if detail_resp.status_code != 200:
                        raise ProviderHttpError(
                            f"SmartRecruiters detail returned HTTP {detail_resp.status_code} "
                            f"for company '{config.company_identifier}', posting '{ext_id}'.",
                            status_code=detail_resp.status_code,
                        )
                    try:
                        detail_data = detail_resp.json()
                    except ValueError as exc:
                        raise ProviderPayloadError(
                            f"Invalid JSON in SmartRecruiters detail for posting '{ext_id}': {exc}"
                        ) from exc
                    if not isinstance(detail_data, dict):
                        raise ProviderPayloadError(
                            f"Expected JSON object in SmartRecruiters detail for posting '{ext_id}'."
                        )
                    merged.update(detail_data)

                merged.setdefault("_company_identifier", config.company_identifier)

                title = (
                    str(merged.get("name") or merged.get("title") or "").strip()
                    or (summary.name or summary.title or "").strip()
                )
                if not title:
                    raise ProviderPayloadError(
                        f"SmartRecruiters posting '{ext_id}' missing title/name."
                    )

                posting_url = (
                    str(merged.get("postingUrl") or "").strip()
                    or f"https://jobs.smartrecruiters.com/{config.company_identifier}/{ext_id}"
                )

                yield RawPosting(
                    external_id=ext_id,
                    url=posting_url,
                    title=title,
                    payload=merged,
                )

            fetched_count = len(page.content)
            offset += fetched_count
            if (
                fetched_count < self.PAGE_LIMIT
                or new_in_page == 0
                or (page.totalFound is not None and offset >= page.totalFound)
            ):
                break

    def normalize(self, raw: RawPosting) -> NormalizedPosting:
        try:
            posting = _SRPosting.model_validate(raw.payload)
        except ValidationError as exc:
            raise ProviderPayloadError(f"Invalid SmartRecruiters raw payload: {exc}") from exc

        title = (posting.name or posting.title or raw.title).strip()
        company_identifier = str(raw.payload.get("_company_identifier") or "").strip()

        work_mode: WorkMode | None = None
        locations: list[RawLocation] = []
        if posting.location is not None:
            if posting.location.hybrid is True:
                work_mode = WorkMode.HYBRID
            elif posting.location.remote is True:
                work_mode = WorkMode.REMOTE

            country = _format_sr_country(posting.location.country)
            parts = [
                p.strip()
                for p in (posting.location.city, posting.location.region, country)
                if p and p.strip()
            ]
            loc_str = ", ".join(parts) if parts else (posting.location.fullLocation or "").strip()
            if loc_str:
                locations.append(
                    RawLocation(
                        raw=loc_str,
                        is_remote=bool(
                            posting.location.remote is True or "remote" in loc_str.lower()
                        ),
                    )
                )
            elif work_mode == WorkMode.REMOTE:
                locations.append(RawLocation(raw="Remote", is_remote=True))

        employment_type = None
        for emp_item in (posting.typeOfEmployment, posting.positionType):
            if emp_item is None:
                continue
            employment_type = map_employment_type(emp_item.label) or map_employment_type(
                str(emp_item.id) if emp_item.id is not None else None
            )
            if employment_type is not None:
                break

        description_html = _build_sr_description_html(posting.jobAd)
        description_text = html_to_text(description_html)

        posting_id = str(posting.id).strip()
        posting_url = (posting.postingUrl or "").strip() or (
            f"https://jobs.smartrecruiters.com/{company_identifier}/{posting_id}"
            if company_identifier
            else raw.url
        )
        apply_url = (posting.applyUrl or "").strip() or posting_url

        department: str | None = None
        if posting.department and posting.department.label and posting.department.label.strip():
            department = posting.department.label.strip()
        elif posting.function and posting.function.label and posting.function.label.strip():
            department = posting.function.label.strip()

        company_name = (
            posting.company.name.strip()
            if posting.company and posting.company.name and posting.company.name.strip()
            else None
        )

        ref_number = (
            str(posting.refNumber).strip()
            if posting.refNumber is not None and str(posting.refNumber).strip()
            else None
        )

        return NormalizedPosting(
            external_id=posting_id,
            title=title,
            company_name=company_name,
            locations=locations,
            employment_type=employment_type,
            work_mode=work_mode,
            description_html=description_html,
            description_text=description_text,
            published_at=parse_flexible_datetime(posting.releasedDate),
            posting_url=posting_url,
            apply_url=apply_url,
            requisition_id=ref_number,
            department=department,
        )

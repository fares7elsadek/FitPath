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


class RecruiteeConfig(BaseModel):
    subdomain: str = Field(min_length=1, max_length=200, pattern=r"^[a-zA-Z0-9-]+$")
    department: str | None = Field(default=None, min_length=1, max_length=200)
    tag: str | None = Field(default=None, min_length=1, max_length=200)


class _RecruiteeLocationObj(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str | None = None
    city: str | None = None
    state: str | None = None
    state_name: str | None = None
    country: str | None = None
    country_code: str | None = None


class _RecruiteeSalary(BaseModel):
    model_config = ConfigDict(extra="ignore")
    min: Decimal | None = None
    max: Decimal | None = None
    currency: str | None = None
    period: str | None = None
    interval: str | None = None


class _RecruiteeOffer(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: int | str
    slug: str | None = None
    title: str
    company_name: str | None = None
    status: str | None = None
    kind: str | None = None
    department: str | None = None
    location: str | _RecruiteeLocationObj | None = None
    locations: list[_RecruiteeLocationObj] = Field(default_factory=list)
    city: str | None = None
    state: str | None = None
    state_name: str | None = None
    country: str | None = None
    country_code: str | None = None
    remote: bool | str | None = None
    hybrid: bool | None = None
    on_site: bool | None = None
    employment_type_code: str | None = None
    employment_type: str | None = None
    description: str | None = None
    requirements: str | None = None
    careers_url: str | None = None
    careers_apply_url: str | None = None
    salary: _RecruiteeSalary | None = None
    published_at: str | None = None
    created_at: str | None = None


class _RecruiteeOffersResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")
    offers: list[dict[str, Any]]


def _format_location_obj(loc: _RecruiteeLocationObj) -> str:
    parts = [
        p.strip()
        for p in (loc.city, loc.state_name or loc.state, loc.country or loc.country_code)
        if p and p.strip()
    ]
    if parts:
        return ", ".join(parts)
    if loc.name and loc.name.strip():
        return loc.name.strip()
    return ""


def _resolve_recruitee_work_mode(offer: _RecruiteeOffer) -> WorkMode | None:
    if offer.hybrid is True:
        return WorkMode.HYBRID
    if isinstance(offer.remote, str):
        mapped = map_work_mode(offer.remote)
        if mapped is not None:
            return mapped
    if offer.remote is True:
        return WorkMode.REMOTE
    if offer.on_site is True and offer.remote is not True and offer.hybrid is not True:
        return WorkMode.ONSITE
    return None


def _extract_recruitee_locations(
    offer: _RecruiteeOffer, work_mode: WorkMode | None
) -> list[RawLocation]:
    locations: list[RawLocation] = []
    seen: set[str] = set()

    def _add(raw_str: str) -> None:
        cleaned = raw_str.strip()
        if not cleaned:
            return
        key = cleaned.lower()
        if key in seen:
            return
        seen.add(key)
        locations.append(
            RawLocation(
                raw=cleaned,
                is_remote=bool(work_mode == WorkMode.REMOTE or "remote" in key),
            )
        )

    if offer.locations:
        for loc_obj in offer.locations:
            formatted = _format_location_obj(loc_obj)
            if formatted:
                _add(formatted)
    elif isinstance(offer.location, _RecruiteeLocationObj):
        formatted = _format_location_obj(offer.location)
        if formatted:
            _add(formatted)
    else:
        flat_parts = [
            p.strip()
            for p in (
                offer.city,
                offer.state_name or offer.state,
                offer.country or offer.country_code,
            )
            if p and p.strip()
        ]
        if flat_parts:
            _add(", ".join(flat_parts))
        elif isinstance(offer.location, str) and offer.location.strip():
            _add(offer.location)

    if not locations and work_mode == WorkMode.REMOTE:
        _add("Remote")

    return locations


@register_provider
class RecruiteeProvider:
    kind: ClassVar[ProviderKind] = ProviderKind.RECRUITEE
    config_model: ClassVar[type[BaseModel]] = RecruiteeConfig

    def build_provider_key(self, config: BaseModel) -> str:
        assert isinstance(config, RecruiteeConfig)
        parts = [config.subdomain.lower()]
        if config.department:
            parts.append(f"dept={config.department.strip().lower()}")
        if config.tag:
            parts.append(f"tag={config.tag.strip().lower()}")
        return ":".join(parts)

    def _endpoint_url(self, config: RecruiteeConfig) -> str:
        return f"https://{config.subdomain}.recruitee.com/api/offers/"

    async def list_postings(
        self,
        config: BaseModel,
        ctx: ProviderContext,
    ) -> AsyncIterator[RawPosting]:
        assert isinstance(config, RecruiteeConfig)
        params: dict[str, Any] = {}
        if config.department:
            params["department"] = config.department.strip()
        if config.tag:
            params["tag"] = config.tag.strip()

        url = self._endpoint_url(config)
        response = await ctx.get(url, params=params or None)

        if response.status_code != 200:
            raise ProviderHttpError(
                f"Recruitee returned HTTP {response.status_code} for subdomain '{config.subdomain}'.",
                status_code=response.status_code,
            )

        try:
            data = response.json()
            parsed = _RecruiteeOffersResponse.model_validate(data)
        except (ValueError, ValidationError) as exc:
            raise ProviderPayloadError(
                f"Invalid Recruitee payload for subdomain '{config.subdomain}': {exc}"
            ) from exc

        seen_ids: set[str] = set()
        for item in parsed.offers:
            try:
                offer = _RecruiteeOffer.model_validate(item)
            except ValidationError as exc:
                raise ProviderPayloadError(
                    f"Invalid Recruitee offer item for subdomain '{config.subdomain}': {exc}"
                ) from exc

            if offer.status and offer.status.strip().lower() != "published":
                continue
            if offer.kind and offer.kind.strip().lower() == "talent_pool":
                continue

            ext_id = str(offer.id).strip()
            if not ext_id or ext_id in seen_ids:
                continue
            seen_ids.add(ext_id)

            posting_url = (offer.careers_url or "").strip()
            if not posting_url:
                if offer.slug and offer.slug.strip():
                    posting_url = f"https://{config.subdomain}.recruitee.com/o/{offer.slug.strip()}"
                else:
                    posting_url = f"https://{config.subdomain}.recruitee.com/o/{ext_id}"

            enriched_payload = dict(item)
            enriched_payload.setdefault("_subdomain", config.subdomain)

            yield RawPosting(
                external_id=ext_id,
                url=posting_url,
                title=offer.title.strip(),
                payload=enriched_payload,
            )

    def normalize(self, raw: RawPosting) -> NormalizedPosting:
        try:
            offer = _RecruiteeOffer.model_validate(raw.payload)
        except ValidationError as exc:
            raise ProviderPayloadError(f"Invalid Recruitee raw payload: {exc}") from exc

        subdomain = str(raw.payload.get("_subdomain") or "").strip()
        work_mode = _resolve_recruitee_work_mode(offer)
        locations = _extract_recruitee_locations(offer, work_mode)

        html_parts: list[str] = []
        if offer.description and offer.description.strip():
            html_parts.append(offer.description.strip())
        if offer.requirements and offer.requirements.strip():
            html_parts.append(f"<h3>Requirements</h3>\n{offer.requirements.strip()}")

        description_html = "\n".join(html_parts) if html_parts else None
        description_text = html_to_text(description_html)

        salary: SalaryRange | None = None
        if offer.salary and (offer.salary.min is not None or offer.salary.max is not None):
            salary = SalaryRange(
                min_amount=offer.salary.min,
                max_amount=offer.salary.max,
                currency=offer.salary.currency,
                interval=offer.salary.interval or offer.salary.period,
            )

        posting_url = (offer.careers_url or "").strip() or raw.url
        apply_url = (offer.careers_apply_url or "").strip()
        if not apply_url:
            if offer.slug and offer.slug.strip() and subdomain:
                apply_url = f"https://{subdomain}.recruitee.com/o/{offer.slug.strip()}/c/new"
            else:
                apply_url = posting_url

        published_at = parse_flexible_datetime(offer.published_at) or parse_flexible_datetime(
            offer.created_at
        )

        return NormalizedPosting(
            external_id=str(offer.id).strip(),
            title=offer.title.strip(),
            company_name=offer.company_name.strip()
            if offer.company_name and offer.company_name.strip()
            else None,
            locations=locations,
            employment_type=map_employment_type(
                offer.employment_type_code or offer.employment_type
            ),
            work_mode=work_mode,
            description_html=description_html,
            description_text=description_text,
            salary=salary,
            published_at=published_at,
            posting_url=posting_url,
            apply_url=apply_url,
            department=offer.department.strip()
            if offer.department and offer.department.strip()
            else None,
        )

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.modules.sources.domain.entities.posting_dto import (
    EmploymentType,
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


class LeverConfig(BaseModel):
    site: str = Field(min_length=1, max_length=200, pattern=r"^[a-zA-Z0-9._-]+$")
    region: Literal["us", "eu"] = "us"


class _LeverCategories(BaseModel):
    model_config = ConfigDict(extra="ignore")
    location: str | None = None
    allLocations: list[str] = Field(default_factory=list)
    commitment: str | None = None
    team: str | None = None
    department: str | None = None


class _LeverSalaryRange(BaseModel):
    model_config = ConfigDict(extra="ignore")
    min: Decimal | None = None
    max: Decimal | None = None
    currency: str | None = None
    interval: str | None = None


class _LeverListSection(BaseModel):
    model_config = ConfigDict(extra="ignore")
    text: str | None = None
    content: str | None = None


class _LeverPosting(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    text: str
    hostedUrl: str
    applyUrl: str | None = None
    categories: _LeverCategories = Field(default_factory=_LeverCategories)
    workplaceType: str | None = None
    description: str | None = None
    descriptionPlain: str | None = None
    additional: str | None = None
    additionalPlain: str | None = None
    lists: list[_LeverListSection] = Field(default_factory=list)
    salaryRange: _LeverSalaryRange | None = None
    createdAt: int | None = None


def _map_lever_work_mode(
    workplace_type: str | None, locations: list[RawLocation]
) -> WorkMode | None:
    if workplace_type:
        low = workplace_type.strip().lower()
        if "remote" in low:
            return WorkMode.REMOTE
        if "hybrid" in low:
            return WorkMode.HYBRID
        if "on-site" in low or "onsite" in low:
            return WorkMode.ONSITE
    if locations and all(loc.is_remote for loc in locations):
        return WorkMode.REMOTE
    return None


def _map_lever_employment_type(commitment: str | None) -> EmploymentType | None:
    if not commitment:
        return None
    low = commitment.strip().lower()
    if "intern" in low:
        return EmploymentType.INTERNSHIP
    if "contract" in low or "freelance" in low:
        return EmploymentType.CONTRACT
    if "part" in low:
        return EmploymentType.PART_TIME
    if "temp" in low:
        return EmploymentType.TEMPORARY
    if "full" in low or "permanent" in low:
        return EmploymentType.FULL_TIME
    return None


@register_provider
class LeverProvider:
    kind: ClassVar[ProviderKind] = ProviderKind.LEVER
    config_model: ClassVar[type[BaseModel]] = LeverConfig

    PAGE_LIMIT = 100

    def build_provider_key(self, config: BaseModel) -> str:
        assert isinstance(config, LeverConfig)
        site = config.site.lower()
        return f"eu:{site}" if config.region == "eu" else site

    def _base_url(self, config: LeverConfig) -> str:
        host = "api.eu.lever.co" if config.region == "eu" else "api.lever.co"
        return f"https://{host}/v0/postings/{config.site}"

    async def list_postings(
        self,
        config: BaseModel,
        ctx: ProviderContext,
    ) -> AsyncIterator[RawPosting]:
        assert isinstance(config, LeverConfig)
        url = self._base_url(config)
        skip = 0

        while True:
            response = await ctx.get(
                url,
                params={"mode": "json", "limit": self.PAGE_LIMIT, "skip": skip},
            )
            if response.status_code != 200:
                raise ProviderHttpError(
                    f"Lever returned HTTP {response.status_code} for site '{config.site}'.",
                    status_code=response.status_code,
                )

            try:
                data: Any = response.json()
            except ValueError as exc:
                raise ProviderPayloadError(
                    f"Invalid JSON from Lever for site '{config.site}': {exc}"
                ) from exc

            if not isinstance(data, list):
                raise ProviderPayloadError(
                    f"Expected JSON list from Lever for site '{config.site}', got {type(data).__name__}."
                )

            if not data:
                break

            for item in data:
                try:
                    posting = _LeverPosting.model_validate(item)
                except ValidationError as exc:
                    raise ProviderPayloadError(
                        f"Invalid Lever posting item for site '{config.site}': {exc}"
                    ) from exc

                yield RawPosting(
                    external_id=posting.id,
                    url=posting.hostedUrl,
                    title=posting.text.strip(),
                    payload=item,
                )

            if len(data) < self.PAGE_LIMIT:
                break
            skip += len(data)

    def normalize(self, raw: RawPosting) -> NormalizedPosting:
        try:
            posting = _LeverPosting.model_validate(raw.payload)
        except ValidationError as exc:
            raise ProviderPayloadError(f"Invalid Lever raw payload: {exc}") from exc

        raw_locs: list[str] = []
        if posting.categories.allLocations:
            raw_locs = [loc.strip() for loc in posting.categories.allLocations if loc.strip()]
        elif posting.categories.location and posting.categories.location.strip():
            raw_locs = [posting.categories.location.strip()]

        locations = [RawLocation(raw=loc, is_remote=("remote" in loc.lower())) for loc in raw_locs]

        sections: list[str] = []
        if posting.descriptionPlain:
            sections.append(posting.descriptionPlain.strip())
        elif posting.description:
            sections.append(html_to_text(posting.description))

        for section in posting.lists:
            heading = (section.text or "").strip()
            body = html_to_text(section.content)
            if heading and body:
                sections.append(f"{heading}\n{body}")
            elif body:
                sections.append(body)

        if posting.additionalPlain:
            sections.append(posting.additionalPlain.strip())
        elif posting.additional:
            sections.append(html_to_text(posting.additional))

        description_text = "\n\n".join(part for part in sections if part).strip()

        salary: SalaryRange | None = None
        if posting.salaryRange and (
            posting.salaryRange.min is not None or posting.salaryRange.max is not None
        ):
            salary = SalaryRange(
                min_amount=posting.salaryRange.min,
                max_amount=posting.salaryRange.max,
                currency=posting.salaryRange.currency,
                interval=posting.salaryRange.interval,
            )

        published_at = (
            datetime.fromtimestamp(posting.createdAt / 1000.0, tz=UTC)
            if posting.createdAt is not None
            else None
        )

        return NormalizedPosting(
            external_id=posting.id,
            title=posting.text.strip(),
            locations=locations,
            employment_type=_map_lever_employment_type(posting.categories.commitment),
            work_mode=_map_lever_work_mode(posting.workplaceType, locations),
            description_html=posting.description,
            description_text=description_text,
            salary=salary,
            published_at=published_at,
            posting_url=posting.hostedUrl,
            apply_url=posting.applyUrl or posting.hostedUrl,
            department=posting.categories.department or posting.categories.team,
        )

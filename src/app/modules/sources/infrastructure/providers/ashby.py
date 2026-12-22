from collections.abc import AsyncIterator
from datetime import datetime
from decimal import Decimal
from typing import Any, ClassVar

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


class AshbyConfig(BaseModel):
    board_name: str = Field(min_length=1, max_length=200, pattern=r"^[a-zA-Z0-9._-]+$")


class _AshbySecondaryLocation(BaseModel):
    model_config = ConfigDict(extra="ignore")
    location: str | None = None


class _AshbyCompComponent(BaseModel):
    model_config = ConfigDict(extra="ignore")
    compensationType: str | None = None
    interval: str | None = None
    currencyCode: str | None = None
    minValue: Decimal | None = None
    maxValue: Decimal | None = None


class _AshbyCompensation(BaseModel):
    model_config = ConfigDict(extra="ignore")
    summaryComponents: list[_AshbyCompComponent] = Field(default_factory=list)


class _AshbyJob(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    title: str
    jobUrl: str
    applyUrl: str | None = None
    location: str | None = None
    secondaryLocations: list[_AshbySecondaryLocation] = Field(default_factory=list)
    isRemote: bool | None = None
    workplaceType: str | None = None
    employmentType: str | None = None
    department: str | None = None
    team: str | None = None
    descriptionHtml: str | None = None
    descriptionPlain: str | None = None
    publishedAt: datetime | None = None
    compensation: _AshbyCompensation | None = None


class _AshbyBoardResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")
    jobs: list[dict[str, Any]]


def _map_ashby_work_mode(workplace_type: str | None, is_remote: bool | None) -> WorkMode | None:
    if workplace_type:
        low = workplace_type.strip().lower()
        if "remote" in low:
            return WorkMode.REMOTE
        if "hybrid" in low:
            return WorkMode.HYBRID
        if "onsite" in low or "on-site" in low:
            return WorkMode.ONSITE
    if is_remote is True:
        return WorkMode.REMOTE
    return None


def _map_ashby_employment_type(raw: str | None) -> EmploymentType | None:
    if not raw:
        return None
    low = raw.strip().lower()
    if "intern" in low:
        return EmploymentType.INTERNSHIP
    if "contract" in low:
        return EmploymentType.CONTRACT
    if "part" in low:
        return EmploymentType.PART_TIME
    if "temp" in low:
        return EmploymentType.TEMPORARY
    if "full" in low:
        return EmploymentType.FULL_TIME
    return None


def _extract_ashby_salary(comp: _AshbyCompensation | None) -> SalaryRange | None:
    if comp is None:
        return None
    for component in comp.summaryComponents:
        if component.minValue is not None or component.maxValue is not None:
            return SalaryRange(
                min_amount=component.minValue,
                max_amount=component.maxValue,
                currency=component.currencyCode,
                interval=component.interval,
            )
    return None


@register_provider
class AshbyProvider:
    kind: ClassVar[ProviderKind] = ProviderKind.ASHBY
    config_model: ClassVar[type[BaseModel]] = AshbyConfig

    BASE_URL = "https://api.ashbyhq.com/posting-api/job-board"

    def build_provider_key(self, config: BaseModel) -> str:
        assert isinstance(config, AshbyConfig)
        return config.board_name.lower()

    async def list_postings(
        self,
        config: BaseModel,
        ctx: ProviderContext,
    ) -> AsyncIterator[RawPosting]:
        assert isinstance(config, AshbyConfig)
        url = f"{self.BASE_URL}/{config.board_name}"
        response = await ctx.get(url, params={"includeCompensation": "true"})

        if response.status_code != 200:
            raise ProviderHttpError(
                f"Ashby returned HTTP {response.status_code} for board '{config.board_name}'.",
                status_code=response.status_code,
            )

        try:
            data = response.json()
            board = _AshbyBoardResponse.model_validate(data)
        except (ValueError, ValidationError) as exc:
            raise ProviderPayloadError(
                f"Invalid Ashby payload for board '{config.board_name}': {exc}"
            ) from exc

        for item in board.jobs:
            try:
                job = _AshbyJob.model_validate(item)
            except ValidationError as exc:
                raise ProviderPayloadError(
                    f"Invalid Ashby job item in board '{config.board_name}': {exc}"
                ) from exc

            yield RawPosting(
                external_id=job.id,
                url=job.jobUrl,
                title=job.title.strip(),
                payload=item,
            )

    def normalize(self, raw: RawPosting) -> NormalizedPosting:
        try:
            job = _AshbyJob.model_validate(raw.payload)
        except ValidationError as exc:
            raise ProviderPayloadError(f"Invalid Ashby raw payload: {exc}") from exc

        work_mode = _map_ashby_work_mode(job.workplaceType, job.isRemote)

        locations: list[RawLocation] = []
        if job.location and job.location.strip():
            loc_str = job.location.strip()
            locations.append(
                RawLocation(
                    raw=loc_str,
                    is_remote=bool(
                        work_mode == WorkMode.REMOTE or "remote" in loc_str.lower()
                    ),
                )
            )
        for sec in job.secondaryLocations:
            if sec.location and sec.location.strip():
                loc_str = sec.location.strip()
                locations.append(RawLocation(raw=loc_str, is_remote=("remote" in loc_str.lower())))

        description_text = (
            job.descriptionPlain.strip()
            if job.descriptionPlain
            else html_to_text(job.descriptionHtml)
        )

        return NormalizedPosting(
            external_id=job.id,
            title=job.title.strip(),
            locations=locations,
            employment_type=_map_ashby_employment_type(job.employmentType),
            work_mode=work_mode,
            description_html=job.descriptionHtml,
            description_text=description_text,
            salary=_extract_ashby_salary(job.compensation),
            published_at=job.publishedAt,
            posting_url=job.jobUrl,
            apply_url=job.applyUrl or job.jobUrl,
            department=job.department or job.team,
        )

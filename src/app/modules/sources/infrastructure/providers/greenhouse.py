from collections.abc import AsyncIterator
from datetime import datetime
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


class GreenhouseConfig(BaseModel):
    board_token: str = Field(min_length=1, max_length=200, pattern=r"^[a-zA-Z0-9._-]+$")


class _GreenhouseLocation(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str | None = None


class _GreenhouseDepartment(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str | None = None


class _GreenhouseJob(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: int | str
    title: str
    absolute_url: str
    location: _GreenhouseLocation | None = None
    content: str | None = None
    updated_at: datetime | None = None
    first_published: datetime | None = None
    requisition_id: str | None = None
    departments: list[_GreenhouseDepartment] = Field(default_factory=list)


class _GreenhouseBoardResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")
    jobs: list[dict[str, Any]]


@register_provider
class GreenhouseProvider:
    kind: ClassVar[ProviderKind] = ProviderKind.GREENHOUSE
    config_model: ClassVar[type[BaseModel]] = GreenhouseConfig

    BASE_URL = "https://boards-api.greenhouse.io/v1/boards"

    def build_provider_key(self, config: BaseModel) -> str:
        assert isinstance(config, GreenhouseConfig)
        return config.board_token.lower()

    async def list_postings(
        self,
        config: BaseModel,
        ctx: ProviderContext,
    ) -> AsyncIterator[RawPosting]:
        assert isinstance(config, GreenhouseConfig)
        url = f"{self.BASE_URL}/{config.board_token}/jobs"
        response = await ctx.get(url, params={"content": "true"})

        if response.status_code != 200:
            raise ProviderHttpError(
                f"Greenhouse returned HTTP {response.status_code} for board '{config.board_token}'.",
                status_code=response.status_code,
            )

        try:
            data = response.json()
            board = _GreenhouseBoardResponse.model_validate(data)
        except (ValueError, ValidationError) as exc:
            raise ProviderPayloadError(
                f"Invalid Greenhouse payload for board '{config.board_token}': {exc}"
            ) from exc

        for item in board.jobs:
            try:
                job = _GreenhouseJob.model_validate(item)
            except ValidationError as exc:
                raise ProviderPayloadError(
                    f"Invalid Greenhouse job item in board '{config.board_token}': {exc}"
                ) from exc

            yield RawPosting(
                external_id=str(job.id),
                url=job.absolute_url,
                title=job.title.strip(),
                payload=item,
            )

    def normalize(self, raw: RawPosting) -> NormalizedPosting:
        try:
            job = _GreenhouseJob.model_validate(raw.payload)
        except ValidationError as exc:
            raise ProviderPayloadError(f"Invalid Greenhouse raw payload: {exc}") from exc

        locations: list[RawLocation] = []
        work_mode: WorkMode | None = None
        if job.location and job.location.name:
            loc_name = job.location.name.strip()
            is_remote = "remote" in loc_name.lower()
            locations.append(RawLocation(raw=loc_name, is_remote=is_remote))
            if is_remote and "hybrid" not in loc_name.lower():
                work_mode = WorkMode.REMOTE
            elif "hybrid" in loc_name.lower():
                work_mode = WorkMode.HYBRID

        department = next(
            (d.name.strip() for d in job.departments if d.name and d.name.strip()),
            None,
        )

        return NormalizedPosting(
            external_id=str(job.id),
            title=job.title.strip(),
            locations=locations,
            work_mode=work_mode,
            description_html=job.content,
            description_text=html_to_text(job.content),
            published_at=job.first_published or job.updated_at,
            posting_url=job.absolute_url,
            apply_url=job.absolute_url,
            requisition_id=job.requisition_id,
            department=department,
        )

from collections.abc import AsyncIterator
import logging
from typing import Any, ClassVar, Literal
import xml.etree.ElementTree as ET

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.modules.sources.domain.entities.posting_dto import (
    EmploymentType,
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
    child_text,
    find_children,
    local_tag,
    map_employment_type,
    parse_flexible_datetime,
    parse_xml_safely,
)

logger = logging.getLogger(__name__)


class PersonioConfig(BaseModel):
    company_slug: str = Field(min_length=1, max_length=200, pattern=r"^[a-zA-Z0-9-]+$")
    domain: Literal["de", "com"] = "de"
    language: str | None = Field(
        default=None,
        min_length=2,
        max_length=10,
        pattern=r"^[a-zA-Z]{2}(?:-[a-zA-Z]{2})?$",
    )


class _PersonioDescriptionSection(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str | None = None
    value: str | None = None


class _PersonioPayload(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    name: str
    subcompany: str | None = None
    offices: list[str] = Field(default_factory=list)
    department: str | None = None
    recruiting_category: str | None = None
    employment_type: str | None = None
    schedule: str | None = None
    created_at: str | None = None
    descriptions: list[_PersonioDescriptionSection] = Field(default_factory=list)
    posting_url: str
    apply_url: str


def _resolve_personio_employment_type(
    employment_type: str | None, schedule: str | None
) -> EmploymentType | None:
    emp_low = (employment_type or "").strip().lower().replace("-", "_").replace(" ", "_")
    sched_low = (schedule or "").strip().lower().replace("-", "_").replace(" ", "_")

    # Specific non-permanent employment types take precedence
    if emp_low and emp_low not in {"permanent", "full_time", "fulltime"}:
        mapped = map_employment_type(employment_type)
        if mapped is not None:
            return mapped

    # Disambiguate permanent + part-time vs full-time via <schedule>
    if sched_low:
        if "part" in sched_low and "full" not in sched_low:
            return EmploymentType.PART_TIME
        if "full" in sched_low:
            return EmploymentType.FULL_TIME

    return map_employment_type(employment_type)


def _is_remote_office(label: str) -> bool:
    low = label.lower()
    return "remote" in low or "home office" in low or "homeoffice" in low


def _extract_personio_offices(pos: ET.Element) -> list[str]:
    offices: list[str] = []
    seen_offices: set[str] = set()

    def _add_office(val: str | None) -> None:
        if not val or not val.strip():
            return
        cleaned = val.strip()
        key = cleaned.lower()
        if key not in seen_offices:
            seen_offices.add(key)
            offices.append(cleaned)

    _add_office(child_text(pos, "office"))
    for add_container in find_children(pos, "additionalOffices"):
        for office_node in find_children(add_container, "office"):
            _add_office(office_node.text)
    return offices


@register_provider
class PersonioProvider:
    kind: ClassVar[ProviderKind] = ProviderKind.PERSONIO
    config_model: ClassVar[type[BaseModel]] = PersonioConfig

    def build_provider_key(self, config: BaseModel) -> str:
        assert isinstance(config, PersonioConfig)
        parts: list[str] = []
        if config.domain != "de":
            parts.append(config.domain)
        parts.append(config.company_slug.lower())
        if config.language:
            parts.append(config.language.lower())
        return ":".join(parts)

    def _feed_url(self, config: PersonioConfig) -> str:
        return f"https://{config.company_slug}.jobs.personio.{config.domain}/xml"

    def _job_url(self, config: PersonioConfig, position_id: str) -> str:
        base = f"https://{config.company_slug}.jobs.personio.{config.domain}/job/{position_id}"
        if config.language:
            return f"{base}?language={config.language}"
        return base

    async def list_postings(
        self,
        config: BaseModel,
        ctx: ProviderContext,
    ) -> AsyncIterator[RawPosting]:
        assert isinstance(config, PersonioConfig)
        url = self._feed_url(config)
        params: dict[str, Any] | None = {"language": config.language} if config.language else None
        response = await ctx.get(url, params=params)

        if response.status_code in {403, 404, 410}:
            raise ProviderHttpError(
                f"Personio XML feed is unavailable (HTTP {response.status_code}) for "
                f"'{config.company_slug}.jobs.personio.{config.domain}'; the employer may have "
                f"disabled the public XML career feed.",
                status_code=response.status_code,
            )

        if response.status_code != 200:
            raise ProviderHttpError(
                f"Personio returned HTTP {response.status_code} for '{config.company_slug}'.",
                status_code=response.status_code,
            )

        content_type = (response.headers.get("content-type") or "").lower()
        if "text/html" in content_type:
            raise ProviderPayloadError(
                f"Personio returned HTML instead of XML for '{config.company_slug}'; "
                f"the public XML career feed may be disabled."
            )

        root = parse_xml_safely(
            response.content,
            provider_label=f"Personio ({config.company_slug}.jobs.personio.{config.domain})",
        )
        if local_tag(root.tag).lower() != "workzag-jobs":
            raise ProviderPayloadError(
                f"Expected <workzag-jobs> root element from Personio for '{config.company_slug}', "
                f"got <{root.tag}>."
            )

        seen_ids: set[str] = set()
        for pos in find_children(root, "position"):
            pos_id = child_text(pos, "id")
            title = child_text(pos, "name")
            if not pos_id or not title:
                logger.warning(
                    "Skipping Personio <position> missing <id> or <name> for '%s'.",
                    config.company_slug,
                )
                continue

            if pos_id in seen_ids:
                continue
            seen_ids.add(pos_id)

            offices = _extract_personio_offices(pos)

            descriptions: list[dict[str, str | None]] = []
            for desc_container in find_children(pos, "jobDescriptions"):
                for desc_node in find_children(desc_container, "jobDescription"):
                    sec_name = child_text(desc_node, "name")
                    sec_val = child_text(desc_node, "value")
                    if sec_val:
                        descriptions.append({"name": sec_name, "value": sec_val})

            posting_url = self._job_url(config, pos_id)
            apply_url = f"{posting_url}#apply"

            payload: dict[str, Any] = {
                "id": pos_id,
                "name": title,
                "subcompany": child_text(pos, "subcompany"),
                "offices": offices,
                "department": child_text(pos, "department"),
                "recruiting_category": child_text(pos, "recruitingCategory"),
                "employment_type": child_text(pos, "employmentType"),
                "schedule": child_text(pos, "schedule"),
                "created_at": child_text(pos, "createdAt"),
                "descriptions": descriptions,
                "posting_url": posting_url,
                "apply_url": apply_url,
            }

            yield RawPosting(
                external_id=pos_id,
                url=posting_url,
                title=title,
                payload=payload,
            )

    def normalize(self, raw: RawPosting) -> NormalizedPosting:
        try:
            pos = _PersonioPayload.model_validate(raw.payload)
        except ValidationError as exc:
            raise ProviderPayloadError(f"Invalid Personio raw payload: {exc}") from exc

        locations = [
            RawLocation(raw=office, is_remote=_is_remote_office(office))
            for office in pos.offices
            if office.strip()
        ]

        work_mode: WorkMode | None = None
        if locations:
            if all(loc.is_remote for loc in locations):
                work_mode = WorkMode.REMOTE
            elif any("hybrid" in loc.raw.lower() for loc in locations):
                work_mode = WorkMode.HYBRID

        html_parts: list[str] = []
        for section in pos.descriptions:
            if not section.value or not section.value.strip():
                continue
            if section.name and section.name.strip():
                html_parts.append(f"<h3>{section.name.strip()}</h3>\n{section.value.strip()}")
            else:
                html_parts.append(section.value.strip())

        description_html = "\n".join(html_parts) if html_parts else None
        description_text = html_to_text(description_html)

        department = (
            pos.department.strip()
            if pos.department and pos.department.strip()
            else (
                pos.recruiting_category.strip()
                if pos.recruiting_category and pos.recruiting_category.strip()
                else None
            )
        )

        return NormalizedPosting(
            external_id=pos.id,
            title=pos.name.strip(),
            company_name=pos.subcompany.strip()
            if pos.subcompany and pos.subcompany.strip()
            else None,
            locations=locations,
            employment_type=_resolve_personio_employment_type(pos.employment_type, pos.schedule),
            work_mode=work_mode,
            description_html=description_html,
            description_text=description_text,
            published_at=parse_flexible_datetime(pos.created_at),
            posting_url=pos.posting_url,
            apply_url=pos.apply_url,
            department=department,
        )

from collections.abc import AsyncIterator
import hashlib
import logging
import re
from typing import Any, ClassVar
from urllib.parse import urlparse
import xml.etree.ElementTree as ET

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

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
    child_text,
    find_children,
    local_tag,
    map_employment_type,
    map_work_mode,
    parse_flexible_datetime,
    parse_xml_safely,
)

logger = logging.getLogger(__name__)

_TEAMTAILOR_HOST_RE = re.compile(r"^([a-z0-9-]+)\.teamtailor\.com$", re.IGNORECASE)


class TeamtailorConfig(BaseModel):
    company_slug: str | None = Field(
        default=None,
        min_length=1,
        max_length=200,
        pattern=r"^[a-zA-Z0-9-]+$",
    )
    feed_url: str | None = Field(default=None, min_length=8, max_length=2048)

    @model_validator(mode="after")
    def _validate_target(self) -> "TeamtailorConfig":
        if not self.company_slug and not self.feed_url:
            raise ValueError("Provide either 'company_slug' or 'feed_url' for Teamtailor.")
        if self.feed_url is not None:
            cleaned = self.feed_url.strip()
            parsed = urlparse(cleaned)
            if parsed.scheme.lower() not in {"http", "https"} or not parsed.hostname:
                raise ValueError("Teamtailor 'feed_url' must be a valid http(s) URL.")
            if parsed.username or parsed.password:
                raise ValueError("Teamtailor 'feed_url' must not contain credentials.")
            self.feed_url = cleaned
        return self


class _TeamtailorPayload(BaseModel):
    model_config = ConfigDict(extra="ignore")
    guid: str | None = None
    title: str
    link: str
    description: str | None = None
    pub_date: str | None = None
    remote_status: str | None = None
    locations: list[str] = Field(default_factory=list)
    department: str | None = None
    employment_type: str | None = None
    company_name: str | None = None


def _bounded_external_id(candidate: str) -> str:
    cleaned = candidate.strip()
    if len(cleaned) <= 255:
        return cleaned
    return hashlib.sha256(cleaned.encode("utf-8")).hexdigest()


def _extract_rss_locations(item: ET.Element) -> list[str]:
    loc_nodes: list[ET.Element] = []
    for container in find_children(item, "locations"):
        loc_nodes.extend(find_children(container, "location"))
    loc_nodes.extend(find_children(item, "location"))

    results: list[str] = []
    seen: set[str] = set()

    def _add(val: str) -> None:
        cleaned = val.strip()
        if not cleaned:
            return
        key = cleaned.lower()
        if key not in seen:
            seen.add(key)
            results.append(cleaned)

    for node in loc_nodes:
        city = child_text(node, "city")
        country = child_text(node, "country")
        name = child_text(node, "name")
        parts = [p for p in (city, country) if p]
        if parts:
            _add(", ".join(parts))
        elif name:
            _add(name)
        elif node.text and node.text.strip():
            _add(node.text.strip())

    return results


@register_provider
class TeamtailorProvider:
    kind: ClassVar[ProviderKind] = ProviderKind.TEAMTAILOR
    config_model: ClassVar[type[BaseModel]] = TeamtailorConfig

    PAGE_LIMIT = 100

    def build_provider_key(self, config: BaseModel) -> str:
        assert isinstance(config, TeamtailorConfig)
        if config.feed_url:
            parsed = urlparse(config.feed_url)
            host = (parsed.hostname or "").lower()
            path = (parsed.path or "").rstrip("/")
            match = _TEAMTAILOR_HOST_RE.match(host)
            if match and path in {"", "/jobs.rss"}:
                return match.group(1).lower()
            normalized = f"{host}{path}" if path else host
            if len(normalized) <= 255:
                return normalized
            digest = hashlib.sha256(config.feed_url.encode("utf-8")).hexdigest()[:32]
            return f"{host[:200]}:{digest}"
        assert config.company_slug is not None
        return config.company_slug.lower()

    def _feed_url(self, config: TeamtailorConfig) -> str:
        if config.feed_url:
            return config.feed_url
        assert config.company_slug is not None
        return f"https://{config.company_slug}.teamtailor.com/jobs.rss"

    async def list_postings(
        self,
        config: BaseModel,
        ctx: ProviderContext,
    ) -> AsyncIterator[RawPosting]:
        assert isinstance(config, TeamtailorConfig)
        url = self._feed_url(config)
        host = (urlparse(url).hostname or "").lower()
        is_custom_domain = not bool(_TEAMTAILOR_HOST_RE.match(host))

        offset = 0
        seen_ids: set[str] = set()

        while True:
            response = await ctx.get(
                url,
                params={"per_page": self.PAGE_LIMIT, "offset": offset},
                validate_ssrf=is_custom_domain,
            )
            if response.status_code != 200:
                raise ProviderHttpError(
                    f"Teamtailor returned HTTP {response.status_code} for feed '{url}'.",
                    status_code=response.status_code,
                )

            root = parse_xml_safely(response.content, provider_label=f"Teamtailor ({url})")
            if local_tag(root.tag).lower() != "rss":
                raise ProviderPayloadError(
                    f"Expected <rss> root element from Teamtailor feed '{url}', got <{root.tag}>."
                )

            channels = find_children(root, "channel")
            if not channels:
                raise ProviderPayloadError(
                    f"Missing <channel> element in Teamtailor RSS feed '{url}'."
                )
            channel = channels[0]
            channel_title = child_text(channel, "title")
            items = find_children(channel, "item")
            if not items:
                break

            new_in_page = 0
            for item in items:
                title = child_text(item, "title")
                link = child_text(item, "link")
                guid = child_text(item, "guid")

                if not title:
                    logger.warning(
                        "Skipping Teamtailor RSS item missing <title> in feed '%s'.", url
                    )
                    continue

                resolved_link = link
                if not resolved_link and guid and guid.startswith(("http://", "https://")):
                    resolved_link = guid

                if not resolved_link:
                    logger.warning(
                        "Skipping Teamtailor RSS item '%s' missing <link> in feed '%s'.",
                        title,
                        url,
                    )
                    continue

                raw_id = guid or resolved_link
                ext_id = _bounded_external_id(raw_id)
                if ext_id in seen_ids:
                    continue
                seen_ids.add(ext_id)
                new_in_page += 1

                payload: dict[str, Any] = {
                    "guid": guid,
                    "title": title,
                    "link": resolved_link,
                    "description": child_text(item, "description"),
                    "pub_date": child_text(item, "pubDate"),
                    "remote_status": child_text(item, "remoteStatus"),
                    "locations": _extract_rss_locations(item),
                    "department": child_text(item, "department", "role", "category"),
                    "employment_type": child_text(item, "employmentType", "employment_type"),
                    "company_name": channel_title,
                }

                yield RawPosting(
                    external_id=ext_id,
                    url=resolved_link,
                    title=title,
                    payload=payload,
                )

            if len(items) < self.PAGE_LIMIT or new_in_page == 0:
                break
            offset += len(items)

    def normalize(self, raw: RawPosting) -> NormalizedPosting:
        try:
            item = _TeamtailorPayload.model_validate(raw.payload)
        except ValidationError as exc:
            raise ProviderPayloadError(f"Invalid Teamtailor raw payload: {exc}") from exc

        work_mode = map_work_mode(item.remote_status)

        locations = [
            RawLocation(
                raw=loc,
                is_remote=bool(work_mode == WorkMode.REMOTE or "remote" in loc.lower()),
            )
            for loc in item.locations
            if loc.strip()
        ]
        if not locations and work_mode == WorkMode.REMOTE:
            locations.append(RawLocation(raw="Remote", is_remote=True))

        return NormalizedPosting(
            external_id=raw.external_id,
            title=item.title.strip(),
            company_name=item.company_name.strip()
            if item.company_name and item.company_name.strip()
            else None,
            locations=locations,
            employment_type=map_employment_type(item.employment_type),
            work_mode=work_mode,
            description_html=item.description,
            description_text=html_to_text(item.description),
            published_at=parse_flexible_datetime(item.pub_date),
            posting_url=item.link,
            apply_url=item.link,
            department=item.department.strip()
            if item.department and item.department.strip()
            else None,
        )

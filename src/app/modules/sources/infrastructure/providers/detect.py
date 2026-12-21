from dataclasses import dataclass
import re
from typing import Any
from urllib.parse import parse_qs, urlparse

from selectolax.lexbor import LexborHTMLParser

from app.modules.sources.domain.entities.source_entity import ProviderKind
from app.shared.infrastructure.http_client import OutboundHttpClient

_GH_HOST_RE = re.compile(r"^(?:job-)?boards(?:\.[a-z]{2,4})?\.greenhouse\.io$")
_LEVER_US_HOSTS = frozenset({"jobs.lever.co", "jobs.us.lever.co"})
_LEVER_EU_HOSTS = frozenset({"jobs.eu.lever.co"})
_ASHBY_HOST_RE = re.compile(r"^jobs(?:\.[a-z]{2,4})?\.ashbyhq\.com$")

_EMBED_GH_RE = re.compile(
    r"(?:job-)?boards(?:\.[a-z]{2,4})?\.greenhouse\.io/([a-zA-Z0-9._-]+)",
    re.IGNORECASE,
)
_EMBED_GH_FOR_RE = re.compile(
    r"greenhouse\.io/embed/job_board(?:[/.]js)?\?[^\"'\s]*\bfor=([a-zA-Z0-9._-]+)",
    re.IGNORECASE,
)
_EMBED_LEVER_RE = re.compile(
    r"jobs\.(?:(eu|us)\.)?lever\.co/([a-zA-Z0-9._-]+)",
    re.IGNORECASE,
)
_EMBED_ASHBY_RE = re.compile(
    r"jobs(?:\.[a-z]{2,4})?\.ashbyhq\.com/([a-zA-Z0-9._-]+)",
    re.IGNORECASE,
)

_IGNORED_SEGMENTS = frozenset({"embed", "v1", "api", "jobs", "postings", "static", "assets"})


@dataclass(frozen=True, slots=True)
class DetectedSource:
    provider_kind: ProviderKind
    provider_key: str
    config: dict[str, Any]
    suggested_name: str
    confidence: str  # "direct_url" | "html_embed"


def _humanize_slug(slug: str) -> str:
    return " ".join(part.capitalize() for part in re.split(r"[-_.]+", slug) if part) or slug


def detect_from_url_only(url: str) -> DetectedSource | None:
    """Detect a supported ATS directly from its canonical job board URL (no HTTP calls)."""
    parsed = urlparse(url.strip())
    host = (parsed.hostname or "").lower()
    segments = [seg for seg in parsed.path.split("/") if seg]

    if _GH_HOST_RE.match(host):
        if segments and segments[0].lower() == "embed":
            qs = parse_qs(parsed.query)
            qs_for = qs.get("for")
            token = qs_for[0] if qs_for else None
            if token:
                return DetectedSource(
                    provider_kind=ProviderKind.GREENHOUSE,
                    provider_key=token.lower(),
                    config={"board_token": token},
                    suggested_name=_humanize_slug(token),
                    confidence="direct_url",
                )
        elif segments and segments[0].lower() not in _IGNORED_SEGMENTS:
            token = segments[0]
            return DetectedSource(
                provider_kind=ProviderKind.GREENHOUSE,
                provider_key=token.lower(),
                config={"board_token": token},
                suggested_name=_humanize_slug(token),
                confidence="direct_url",
            )

    if (
        host == "boards-api.greenhouse.io"
        and len(segments) >= 3
        and segments[0].lower() == "v1"
        and segments[1].lower() == "boards"
        and segments[2].lower() not in _IGNORED_SEGMENTS
    ):
        token = segments[2]
        return DetectedSource(
            provider_kind=ProviderKind.GREENHOUSE,
            provider_key=token.lower(),
            config={"board_token": token},
            suggested_name=_humanize_slug(token),
            confidence="direct_url",
        )

    if host in _LEVER_US_HOSTS and segments and segments[0].lower() not in _IGNORED_SEGMENTS:
        site = segments[0]
        return DetectedSource(
            provider_kind=ProviderKind.LEVER,
            provider_key=site.lower(),
            config={"site": site, "region": "us"},
            suggested_name=_humanize_slug(site),
            confidence="direct_url",
        )

    if host in _LEVER_EU_HOSTS and segments and segments[0].lower() not in _IGNORED_SEGMENTS:
        site = segments[0]
        return DetectedSource(
            provider_kind=ProviderKind.LEVER,
            provider_key=f"eu:{site.lower()}",
            config={"site": site, "region": "eu"},
            suggested_name=_humanize_slug(site),
            confidence="direct_url",
        )

    if _ASHBY_HOST_RE.match(host) and segments and segments[0].lower() not in _IGNORED_SEGMENTS:
        board = segments[0]
        return DetectedSource(
            provider_kind=ProviderKind.ASHBY,
            provider_key=board.lower(),
            config={"board_name": board},
            suggested_name=_humanize_slug(board),
            confidence="direct_url",
        )

    return None


def detect_from_html(html_content: str) -> DetectedSource | None:
    """Inspect a career page's HTML for embedded Greenhouse, Lever, or Ashby boards."""
    tree = LexborHTMLParser(html_content)
    candidates: list[str] = []
    for node in tree.css("script[src], iframe[src], a[href]"):
        val = node.attributes.get("src") or node.attributes.get("href")
        if val:
            candidates.append(val)

    blob = "\n".join(candidates)

    if match := _EMBED_GH_FOR_RE.search(blob):
        token = match.group(1)
        return DetectedSource(
            provider_kind=ProviderKind.GREENHOUSE,
            provider_key=token.lower(),
            config={"board_token": token},
            suggested_name=_humanize_slug(token),
            confidence="html_embed",
        )

    for match in _EMBED_GH_RE.finditer(blob):
        token = match.group(1)
        if token and token.lower() not in _IGNORED_SEGMENTS:
            return DetectedSource(
                provider_kind=ProviderKind.GREENHOUSE,
                provider_key=token.lower(),
                config={"board_token": token},
                suggested_name=_humanize_slug(token),
                confidence="html_embed",
            )

    for match in _EMBED_LEVER_RE.finditer(blob):
        is_eu = (match.group(1) or "").lower() == "eu"
        site = match.group(2)
        if site.lower() not in _IGNORED_SEGMENTS:
            region = "eu" if is_eu else "us"
            return DetectedSource(
                provider_kind=ProviderKind.LEVER,
                provider_key=f"eu:{site.lower()}" if is_eu else site.lower(),
                config={"site": site, "region": region},
                suggested_name=_humanize_slug(site),
                confidence="html_embed",
            )

    for match in _EMBED_ASHBY_RE.finditer(blob):
        board = match.group(1)
        if board.lower() not in _IGNORED_SEGMENTS:
            return DetectedSource(
                provider_kind=ProviderKind.ASHBY,
                provider_key=board.lower(),
                config={"board_name": board},
                suggested_name=_humanize_slug(board),
                confidence="html_embed",
            )

    return None


async def detect_source_from_url(
    url: str,
    http_client: OutboundHttpClient,
    *,
    resolve_host: bool = True,
) -> DetectedSource | None:
    """Detect ATS directly from URL patterns or by fetching the career page safely."""
    direct = detect_from_url_only(url)
    if direct is not None:
        return direct

    response = await http_client.get(
        url,
        validate_ssrf=True,
        resolve_host=resolve_host,
        follow_redirects=True,
    )
    if response.status_code != 200:
        return None

    # Check final redirected URL first (e.g. acme.com/careers -> boards.greenhouse.io/acme)
    final_direct = detect_from_url_only(str(response.url))
    if final_direct is not None:
        return DetectedSource(
            provider_kind=final_direct.provider_kind,
            provider_key=final_direct.provider_key,
            config=final_direct.config,
            suggested_name=final_direct.suggested_name,
            confidence="html_embed",
        )

    return detect_from_html(response.text)

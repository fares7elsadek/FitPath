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
_WORKABLE_SUBDOMAIN_RE = re.compile(r"^([a-z0-9-]+)\.workable\.com$")
_RECRUITEE_HOST_RE = re.compile(r"^([a-z0-9-]+)\.recruitee\.com$")
_TEAMTAILOR_HOST_RE = re.compile(r"^([a-z0-9-]+)\.teamtailor\.com$")
_SMARTRECRUITERS_HOSTS = frozenset({"careers.smartrecruiters.com", "jobs.smartrecruiters.com"})
_PERSONIO_HOST_RE = re.compile(r"^([a-z0-9-]+)\.jobs\.personio\.(de|com)$")
_PERSONIO_LANG_RE = re.compile(r"^[a-zA-Z]{2}(?:-[a-zA-Z]{2})?$")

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
_EMBED_WORKABLE_RE = re.compile(
    r"apply\.workable\.com/(?:api/v1/widget/accounts/)?([a-zA-Z0-9._-]+)",
    re.IGNORECASE,
)
_EMBED_RECRUITEE_RE = re.compile(
    r"https?://([a-zA-Z0-9-]+)\.recruitee\.com(?:/|\"|'|\s|$)",
    re.IGNORECASE,
)
_EMBED_TEAMTAILOR_RE = re.compile(
    r"https?://([a-zA-Z0-9-]+)\.teamtailor\.com(?:/|\"|'|\s|$)",
    re.IGNORECASE,
)
_EMBED_SMARTRECRUITERS_RE = re.compile(
    r"(?:careers|jobs)\.smartrecruiters\.com/([a-zA-Z0-9._-]+)",
    re.IGNORECASE,
)
_EMBED_PERSONIO_RE = re.compile(
    r"https?://([a-zA-Z0-9-]+)\.jobs\.personio\.(de|com)(?:/|\"|'|\s|$)",
    re.IGNORECASE,
)

_IGNORED_SEGMENTS = frozenset(
    {"embed", "v1", "api", "jobs", "postings", "static", "assets", "oneclick-ui"}
)
_IGNORED_SUBDOMAINS = frozenset(
    {"www", "apply", "app", "api", "help", "docs", "support", "blog", "resources", "careers"}
)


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

    if host == "apply.workable.com" and segments:
        if (
            len(segments) >= 5
            and segments[0].lower() == "api"
            and segments[1].lower() == "v1"
            and segments[2].lower() == "widget"
            and segments[3].lower() == "accounts"
        ):
            slug = segments[4]
            return DetectedSource(
                provider_kind=ProviderKind.WORKABLE,
                provider_key=slug.lower(),
                config={"account_slug": slug},
                suggested_name=_humanize_slug(slug),
                confidence="direct_url",
            )
        if segments[0].lower() not in _IGNORED_SEGMENTS:
            slug = segments[0]
            return DetectedSource(
                provider_kind=ProviderKind.WORKABLE,
                provider_key=slug.lower(),
                config={"account_slug": slug},
                suggested_name=_humanize_slug(slug),
                confidence="direct_url",
            )

    if (match := _WORKABLE_SUBDOMAIN_RE.match(host)) and match.group(1) not in _IGNORED_SUBDOMAINS:
        slug = match.group(1)
        return DetectedSource(
            provider_kind=ProviderKind.WORKABLE,
            provider_key=slug.lower(),
            config={"account_slug": slug},
            suggested_name=_humanize_slug(slug),
            confidence="direct_url",
        )

    if (match := _RECRUITEE_HOST_RE.match(host)) and match.group(1) not in _IGNORED_SUBDOMAINS:
        sub = match.group(1)
        return DetectedSource(
            provider_kind=ProviderKind.RECRUITEE,
            provider_key=sub.lower(),
            config={"subdomain": sub},
            suggested_name=_humanize_slug(sub),
            confidence="direct_url",
        )

    if (match := _TEAMTAILOR_HOST_RE.match(host)) and match.group(1) not in _IGNORED_SUBDOMAINS:
        slug = match.group(1)
        return DetectedSource(
            provider_kind=ProviderKind.TEAMTAILOR,
            provider_key=slug.lower(),
            config={"company_slug": slug},
            suggested_name=_humanize_slug(slug),
            confidence="direct_url",
        )

    if host in _SMARTRECRUITERS_HOSTS and segments and segments[0].lower() not in _IGNORED_SEGMENTS:
        company_id = segments[0]
        return DetectedSource(
            provider_kind=ProviderKind.SMARTRECRUITERS,
            provider_key=company_id.lower(),
            config={"company_identifier": company_id},
            suggested_name=_humanize_slug(company_id),
            confidence="direct_url",
        )

    if (
        host == "api.smartrecruiters.com"
        and len(segments) >= 3
        and segments[0].lower() == "v1"
        and segments[1].lower() == "companies"
        and segments[2].lower() not in _IGNORED_SEGMENTS
    ):
        company_id = segments[2]
        return DetectedSource(
            provider_kind=ProviderKind.SMARTRECRUITERS,
            provider_key=company_id.lower(),
            config={"company_identifier": company_id},
            suggested_name=_humanize_slug(company_id),
            confidence="direct_url",
        )

    if (match := _PERSONIO_HOST_RE.match(host)) and match.group(1) not in _IGNORED_SUBDOMAINS:
        slug = match.group(1)
        domain = match.group(2).lower()
        qs = parse_qs(parsed.query)
        lang_vals = qs.get("language")
        lang = (
            lang_vals[0].strip()
            if lang_vals and _PERSONIO_LANG_RE.match(lang_vals[0].strip())
            else None
        )
        cfg: dict[str, Any] = {"company_slug": slug, "domain": domain}
        key_parts: list[str] = []
        if domain != "de":
            key_parts.append(domain)
        key_parts.append(slug.lower())
        if lang:
            cfg["language"] = lang
            key_parts.append(lang.lower())
        return DetectedSource(
            provider_kind=ProviderKind.PERSONIO,
            provider_key=":".join(key_parts),
            config=cfg,
            suggested_name=_humanize_slug(slug),
            confidence="direct_url",
        )

    return None


def detect_from_html(html_content: str) -> DetectedSource | None:
    """Inspect a career page's HTML for embedded supported ATS boards."""
    tree = LexborHTMLParser(html_content)
    candidates: list[str] = []
    for node in tree.css("script[src], iframe[src], a[href], link[href]"):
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

    for match in _EMBED_WORKABLE_RE.finditer(blob):
        slug = match.group(1)
        if slug.lower() not in _IGNORED_SEGMENTS:
            return DetectedSource(
                provider_kind=ProviderKind.WORKABLE,
                provider_key=slug.lower(),
                config={"account_slug": slug},
                suggested_name=_humanize_slug(slug),
                confidence="html_embed",
            )

    for match in _EMBED_RECRUITEE_RE.finditer(blob):
        sub = match.group(1)
        if sub.lower() not in _IGNORED_SUBDOMAINS:
            return DetectedSource(
                provider_kind=ProviderKind.RECRUITEE,
                provider_key=sub.lower(),
                config={"subdomain": sub},
                suggested_name=_humanize_slug(sub),
                confidence="html_embed",
            )

    for match in _EMBED_TEAMTAILOR_RE.finditer(blob):
        slug = match.group(1)
        if slug.lower() not in _IGNORED_SUBDOMAINS:
            return DetectedSource(
                provider_kind=ProviderKind.TEAMTAILOR,
                provider_key=slug.lower(),
                config={"company_slug": slug},
                suggested_name=_humanize_slug(slug),
                confidence="html_embed",
            )

    for match in _EMBED_SMARTRECRUITERS_RE.finditer(blob):
        company_id = match.group(1)
        if company_id.lower() not in _IGNORED_SEGMENTS:
            return DetectedSource(
                provider_kind=ProviderKind.SMARTRECRUITERS,
                provider_key=company_id.lower(),
                config={"company_identifier": company_id},
                suggested_name=_humanize_slug(company_id),
                confidence="html_embed",
            )

    for match in _EMBED_PERSONIO_RE.finditer(blob):
        slug = match.group(1)
        domain = match.group(2).lower()
        if slug.lower() not in _IGNORED_SUBDOMAINS:
            key = f"{domain}:{slug.lower()}" if domain != "de" else slug.lower()
            return DetectedSource(
                provider_kind=ProviderKind.PERSONIO,
                provider_key=key,
                config={"company_slug": slug, "domain": domain},
                suggested_name=_humanize_slug(slug),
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

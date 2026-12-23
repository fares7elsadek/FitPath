import logging
import re
from typing import Protocol
from urllib.parse import urljoin, urlparse

from selectolax.lexbor import LexborHTMLParser

from app.modules.companies.domain.entities.company_entity import normalize_domain
from app.shared.domain.exceptions import ValidationException
from app.shared.infrastructure.http_client import OutboundHttpClient

logger = logging.getLogger(__name__)

_ATS_DOMAINS = frozenset(
    {
        "greenhouse.io",
        "boards.greenhouse.io",
        "job-boards.greenhouse.io",
        "lever.co",
        "jobs.lever.co",
        "jobs.eu.lever.co",
        "ashbyhq.com",
        "jobs.ashbyhq.com",
        "myworkdayjobs.com",
        "smartrecruiters.com",
        "jobs.smartrecruiters.com",
        "workable.com",
        "apply.workable.com",
        "recruitee.com",
        "teamtailor.com",
        "personio.de",
        "personio.com",
        "linkedin.com",
    }
)
_SIZE_RE = re.compile(r"(\d+)\s*x\s*(\d+)", re.IGNORECASE)


class CompanyLogoResolver(Protocol):
    async def resolve_logo_url(
        self,
        *,
        website_domain: str | None,
        careers_url: str | None = None,
    ) -> str | None: ...


def infer_company_domain(
    *,
    website_domain: str | None,
    careers_url: str | None = None,
) -> str | None:
    """Return normalized website_domain, or infer from a non-ATS careers_url."""
    explicit = normalize_domain(website_domain)
    if explicit:
        return explicit

    inferred = normalize_domain(careers_url)
    if not inferred:
        return None

    for ats in _ATS_DOMAINS:
        if inferred == ats or inferred.endswith(f".{ats}"):
            return None
    return inferred


def _score_icon_link(rel: str, href: str, sizes: str | None) -> int:
    rel_low = rel.lower()
    href_low = href.lower().split("?")[0]
    score = 0

    if "apple-touch-icon" in rel_low:
        score += 100
    elif "icon" in rel_low:
        score += 60

    if href_low.endswith(".svg"):
        score += 50
    elif href_low.endswith(".png"):
        score += 30
    elif href_low.endswith(".webp"):
        score += 25
    elif href_low.endswith(".ico"):
        score += 10

    if sizes:
        match = _SIZE_RE.search(sizes)
        if match:
            px = max(int(match.group(1)), int(match.group(2)))
            score += min(px, 256) // 4

    return score


def extract_logo_from_html(html_content: str, base_url: str) -> str | None:
    """Pick the highest-quality favicon/apple-touch-icon URL from HTML <head>."""
    tree = LexborHTMLParser(html_content)
    best_url: str | None = None
    best_score = -1

    for node in tree.css("link[rel][href]"):
        rel = (node.attributes.get("rel") or "").strip()
        href = (node.attributes.get("href") or "").strip()
        if not href or href.startswith("data:"):
            continue
        rel_low = rel.lower()
        if "icon" not in rel_low:
            continue

        resolved = urljoin(base_url, href)
        scheme = urlparse(resolved).scheme.lower()
        if scheme not in {"http", "https"}:
            continue

        score = _score_icon_link(rel, href, node.attributes.get("sizes"))
        if score > best_score:
            best_score = score
            best_url = resolved

    return best_url


def google_favicon_fallback(domain: str) -> str:
    return f"https://www.google.com/s2/favicons?domain={domain}&sz=128"


class HttpCompanyLogoResolver:
    """Fetch a company's logo URL from its homepage HTML with SSRF protection."""

    def __init__(self, http_client: OutboundHttpClient) -> None:
        self._http_client = http_client

    async def resolve_logo_url(
        self,
        *,
        website_domain: str | None,
        careers_url: str | None = None,
    ) -> str | None:
        domain = infer_company_domain(
            website_domain=website_domain,
            careers_url=careers_url,
        )
        if not domain:
            return None

        target_url = f"https://{domain}"
        try:
            response = await self._http_client.get(
                target_url,
                validate_ssrf=True,
                follow_redirects=True,
            )
            if response.status_code == 200 and response.text:
                extracted = extract_logo_from_html(response.text, str(response.url))
                if extracted:
                    return extracted
        except ValidationException:
            # SSRF guard blocked the target host -> do not leak or guess a fallback
            logger.warning("Blocked unsafe logo lookup for domain '%s'.", domain)
            return None
        except Exception as exc:
            logger.info(
                "Logo HTML fetch failed for '%s' (%s); using favicon fallback.", domain, exc
            )

        return google_favicon_fallback(domain)

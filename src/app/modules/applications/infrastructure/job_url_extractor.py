import json
import logging
import re
from typing import Any
from urllib.parse import parse_qs, urlparse

from selectolax.lexbor import LexborHTMLParser

from app.modules.applications.domain.services.job_url_extractor import (
    ExtractedJobUrlData,
)
from app.modules.sources.infrastructure.providers.html_utils import (
    html_to_text,
    unescape_text,
)
from app.shared.domain.exceptions import ValidationException
from app.shared.infrastructure.http_client import OutboundHttpClient

logger = logging.getLogger(__name__)

_GH_HOST_RE = re.compile(r"^(?:job-)?boards(?:\.[a-z]{2,4})?\.greenhouse\.io$", re.IGNORECASE)
_LEVER_HOST_RE = re.compile(r"^jobs\.(?:(eu|us)\.)?lever\.co$", re.IGNORECASE)
_ASHBY_HOST_RE = re.compile(r"^jobs(?:\.[a-z]{2,4})?\.ashbyhq\.com$", re.IGNORECASE)

_AUTHWALL_URL_HINTS = ("/login", "/signin", "/authwall", "/checkpoint", "/uas/login")
_AUTHWALL_TEXT_RE = re.compile(
    r"(?:sign in to view|join linkedin|log in to continue|verify you are human|enable javascript and cookies|access denied|cloudflare)",
    re.IGNORECASE,
)


def _humanize_slug(slug: str) -> str:
    return " ".join(part.capitalize() for part in re.split(r"[-_.]+", slug) if part) or slug


def _normalize_work_mode(raw: str | None) -> str | None:
    if not raw:
        return None
    low = raw.strip().lower()
    if "remote" in low or "telecommute" in low:
        return "remote"
    if "hybrid" in low:
        return "hybrid"
    if "onsite" in low or "on-site" in low or "in-office" in low:
        return "onsite"
    return None


def _extract_json_ld_job(html: str, final_url: str) -> ExtractedJobUrlData | None:
    tree = LexborHTMLParser(html)
    job_obj: dict[str, Any] | None = None

    for script in tree.css('script[type="application/ld+json"]'):
        raw_text = (script.text() or "").strip()
        if not raw_text:
            continue
        try:
            parsed = json.loads(raw_text)
        except ValueError:
            continue

        candidates: list[Any] = []
        if isinstance(parsed, list):
            candidates.extend(parsed)
        elif isinstance(parsed, dict):
            if isinstance(parsed.get("@graph"), list):
                candidates.extend(parsed["@graph"])
            candidates.append(parsed)

        for cand in candidates:
            if not isinstance(cand, dict):
                continue
            typ = cand.get("@type")
            is_job = typ == "JobPosting" or (isinstance(typ, list) and "JobPosting" in typ)
            if is_job:
                job_obj = cand
                break
        if job_obj is not None:
            break

    if job_obj is None:
        return None

    title = unescape_text(str(job_obj.get("title") or "")) or None

    org = job_obj.get("hiringOrganization")
    company: str | None = None
    if isinstance(org, dict):
        company = unescape_text(str(org.get("name") or "")) or None
    elif isinstance(org, str):
        company = unescape_text(org) or None

    # Location extraction from JobPosting.jobLocation
    loc_parts: list[str] = []
    raw_loc = job_obj.get("jobLocation")
    loc_list = raw_loc if isinstance(raw_loc, list) else ([raw_loc] if raw_loc else [])
    for item in loc_list:
        if not isinstance(item, dict):
            continue
        addr = item.get("address")
        if isinstance(addr, dict):
            pieces = [
                unescape_text(str(addr.get(k) or ""))
                for k in ("addressLocality", "addressRegion", "addressCountry")
            ]
            joined = ", ".join(p for p in pieces if p)
            if joined:
                loc_parts.append(joined)
        elif isinstance(addr, str) and addr.strip():
            cleaned_addr = unescape_text(addr)
            if cleaned_addr:
                loc_parts.append(cleaned_addr)

    work_mode = _normalize_work_mode(str(job_obj.get("jobLocationType") or ""))
    if work_mode == "remote" and not loc_parts:
        applicant_reqs = job_obj.get("applicantLocationRequirements")
        if isinstance(applicant_reqs, dict) and applicant_reqs.get("name"):
            loc_parts.append(f"Remote ({unescape_text(str(applicant_reqs['name']))})")
        else:
            loc_parts.append("Remote")

    raw_desc = str(job_obj.get("description") or "")
    desc_text = html_to_text(raw_desc)

    partial = not (title and company and len(desc_text) >= 40)
    warning = (
        "Some job details could not be automatically extracted — please review and complete any missing fields."
        if partial
        else None
    )
    return ExtractedJobUrlData(
        fetched=True,
        partial=partial,
        source_method="json_ld",
        job_url=final_url,
        company_name=company,
        job_title=title,
        location_summary=" · ".join(loc_parts[:3]) if loc_parts else None,
        work_mode=work_mode,
        job_description=desc_text,
        warning=warning,
    )


def _extract_html_meta_fallback(html: str, final_url: str) -> ExtractedJobUrlData | None:
    tree = LexborHTMLParser(html)

    def meta(prop: str) -> str | None:
        node = tree.css_first(f'meta[property="{prop}"], meta[name="{prop}"]')
        val = unescape_text(node.attributes.get("content")) if node else ""
        return val or None

    og_title = meta("og:title")
    og_site = meta("og:site_name")
    h1_node = tree.css_first("h1")
    h1_text = unescape_text(h1_node.text(separator=" ", strip=True)) if h1_node else ""
    title_node = tree.css_first("title")
    page_title = unescape_text(title_node.text(separator=" ", strip=True)) if title_node else ""

    job_title = h1_text or og_title or page_title or None
    company_name = og_site

    # Common LinkedIn / career page title pattern: "Company hiring Role in Location | LinkedIn"
    if page_title and " hiring " in page_title and not company_name:
        left, _, right = page_title.partition(" hiring ")
        company_name = left.strip() or None
        if right:
            role_part = right.split(" in ")[0].split(" | ")[0].strip()
            if role_part:
                job_title = role_part

    # Clean noisy site suffixes from og:title / page_title
    if job_title and " | " in job_title:
        parts = [p.strip() for p in job_title.split(" | ") if p.strip()]
        if parts:
            job_title = parts[0]
            if not company_name and len(parts) >= 2 and parts[-1].lower() not in {
                "linkedin",
                "greenhouse",
                "lever",
                "ashby",
                "careers",
                "jobs",
            }:
                company_name = parts[-1]

    if company_name and company_name.lower() in {"linkedin", "greenhouse", "lever", "ashby"}:
        company_name = None

    # Extract main job description container
    desc_text = ""
    for selector in (
        '[class*="job-description"]',
        '[class*="jobDescription"]',
        '[class*="description__text"]',
        '[id*="job-description"]',
        '[class*="posting-description"]',
        "article",
        "main",
    ):
        node = tree.css_first(selector)
        if node is not None:
            candidate_text = html_to_text(node.html)
            if len(candidate_text) >= 120:
                desc_text = candidate_text
                break

    if not desc_text:
        og_desc = html_to_text(meta("og:description") or meta("description") or "")
        if len(og_desc) >= 60:
            desc_text = og_desc

    # Reject auth-wall / anti-bot shells
    combined_check = f"{job_title or ''} {desc_text[:400]}"
    if _AUTHWALL_TEXT_RE.search(combined_check) and len(desc_text) < 400:
        return None

    if not job_title and not desc_text:
        return None

    partial = not (job_title and company_name and len(desc_text) >= 80)
    warning = (
        "Extracted partial details from the page — please verify the company name, title, and job description."
        if partial
        else None
    )
    return ExtractedJobUrlData(
        fetched=True,
        partial=partial,
        source_method="html_meta",
        job_url=final_url,
        company_name=company_name,
        job_title=job_title,
        location_summary=None,
        work_mode=_normalize_work_mode(f"{job_title or ''} {desc_text[:300]}"),
        job_description=desc_text,
        warning=warning,
    )


class HttpJobUrlExtractor:
    """Safely fetch and extract job details from an arbitrary job URL.

    Tries structured sources in order:
    1. Direct ATS public APIs (Greenhouse, Lever, Ashby)
    2. Schema.org JSON-LD ``JobPosting``
    3. OpenGraph / semantic HTML fallback

    Gracefully returns ``fetched=False`` with a clear user-facing warning if a
    site blocks automated fetching (e.g., LinkedIn authwall or Cloudflare).
    """

    def __init__(self, http_client: OutboundHttpClient) -> None:
        self._http = http_client

    async def extract(self, url: str) -> ExtractedJobUrlData:
        cleaned_url = url.strip()
        parsed = urlparse(cleaned_url)
        if parsed.scheme.lower() not in {"http", "https"} or not parsed.hostname:
            raise ValidationException("Please enter a valid http:// or https:// job URL.")

        # Tier 1: Direct ATS APIs when URL matches Greenhouse / Lever / Ashby single posting
        ats_result = await self._try_ats_direct_api(cleaned_url, parsed)
        if ats_result is not None:
            return ats_result

        # Tier 2 & 3: Fetch HTML with SSRF protection
        try:
            response = await self._http.get(
                cleaned_url,
                validate_ssrf=True,
                follow_redirects=True,
            )
        except ValidationException:
            # Propagate SSRF / unsafe URL blocks as 422
            raise
        except Exception as exc:
            logger.info("Job URL fetch failed for %s: %s", cleaned_url, exc)
            return ExtractedJobUrlData(
                fetched=False,
                partial=False,
                source_method="failed",
                job_url=cleaned_url,
                warning=(
                    "Could not reach that job link automatically. "
                    "Please enter the company name, job title, and job description manually below."
                ),
            )

        final_url = str(response.url)
        final_low = final_url.lower()
        host_low = (urlparse(final_url).hostname or "").lower()

        if response.status_code in {401, 403, 429, 999} or any(
            hint in final_low for hint in _AUTHWALL_URL_HINTS
        ):
            site_label = "LinkedIn" if "linkedin.com" in host_low else "That website"
            return ExtractedJobUrlData(
                fetched=False,
                partial=False,
                source_method="failed",
                job_url=cleaned_url,
                warning=(
                    f"{site_label} blocked automated access or requires sign-in (HTTP {response.status_code}). "
                    "Please enter the company name, job title, and paste the job description manually below."
                ),
            )

        if response.status_code != 200 or not response.text:
            return ExtractedJobUrlData(
                fetched=False,
                partial=False,
                source_method="failed",
                job_url=cleaned_url,
                warning=(
                    f"The page returned HTTP {response.status_code}. "
                    "Please enter the company name, job title, and job description manually below."
                ),
            )

        # If redirect landed on a supported ATS board URL, try ATS API directly
        final_parsed = urlparse(final_url)
        if final_url != cleaned_url:
            redirected_ats = await self._try_ats_direct_api(final_url, final_parsed)
            if redirected_ats is not None:
                return redirected_ats

        # Tier 2: JSON-LD JobPosting
        json_ld = _extract_json_ld_job(response.text, final_url)
        if json_ld is not None:
            return json_ld

        # Tier 3: OpenGraph / semantic HTML fallback
        html_meta = _extract_html_meta_fallback(response.text, final_url)
        if html_meta is not None:
            return html_meta

        return ExtractedJobUrlData(
            fetched=False,
            partial=False,
            source_method="failed",
            job_url=final_url,
            warning=(
                "Could not extract structured job details from this page (it may load via JavaScript or require sign-in). "
                "Please enter the company name, job title, and paste the job description manually below."
            ),
        )

    async def _try_ats_direct_api(
        self, url: str, parsed: Any
    ) -> ExtractedJobUrlData | None:
        host = (parsed.hostname or "").lower()
        segments = [seg for seg in parsed.path.split("/") if seg]

        # Greenhouse: /<board>/jobs/<id> or ?gh_jid=<id>
        if _GH_HOST_RE.match(host) and segments:
            board_token = segments[0]
            job_id: str | None = None
            if len(segments) >= 3 and segments[1].lower() == "jobs":
                job_id = segments[2]
            else:
                qs = parse_qs(parsed.query)
                if "gh_jid" in qs and qs["gh_jid"]:
                    job_id = qs["gh_jid"][0]
            if board_token.lower() not in {"embed", "v1"} and job_id:
                try:
                    resp = await self._http.get(
                        f"https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs/{job_id}"
                    )
                    if resp.status_code == 200:
                        data = resp.json()
                        loc_name = (
                            unescape_text((data.get("location") or {}).get("name")) or None
                            if isinstance(data.get("location"), dict)
                            else None
                        )
                        desc = html_to_text(data.get("content"))
                        return ExtractedJobUrlData(
                            fetched=True,
                            partial=False,
                            source_method="ats_api",
                            job_url=data.get("absolute_url") or url,
                            company_name=_humanize_slug(board_token),
                            job_title=unescape_text(str(data.get("title") or "")) or None,
                            location_summary=loc_name,
                            work_mode=_normalize_work_mode(loc_name),
                            job_description=desc,
                        )
                except Exception as exc:
                    logger.debug("Greenhouse direct lookup failed for %s: %s", url, exc)

        # Lever: jobs(.eu).lever.co/<site>/<posting_id>
        if (match := _LEVER_HOST_RE.match(host)) and len(segments) >= 2:
            region = (match.group(1) or "us").lower()
            site, posting_id = segments[0], segments[1]
            api_host = "api.eu.lever.co" if region == "eu" else "api.lever.co"
            try:
                resp = await self._http.get(
                    f"https://{api_host}/v0/postings/{site}/{posting_id}",
                    params={"mode": "json"},
                )
                if resp.status_code == 200:
                    data = resp.json()
                    cats = data.get("categories") or {}
                    parts: list[str] = []
                    if data.get("descriptionPlain"):
                        parts.append(str(data["descriptionPlain"]).strip())
                    elif data.get("description"):
                        parts.append(html_to_text(data["description"]))
                    for sec in data.get("lists") or []:
                        h = str(sec.get("text") or "").strip()
                        b = html_to_text(sec.get("content"))
                        if h and b:
                            parts.append(f"{h}\n{b}")
                    if data.get("additionalPlain"):
                        parts.append(str(data["additionalPlain"]).strip())
                    return ExtractedJobUrlData(
                        fetched=True,
                        partial=False,
                        source_method="ats_api",
                        job_url=data.get("hostedUrl") or url,
                        company_name=_humanize_slug(site),
                        job_title=str(data.get("text") or "").strip() or None,
                        location_summary=cats.get("location"),
                        work_mode=_normalize_work_mode(data.get("workplaceType")),
                        job_description="\n\n".join(p for p in parts if p),
                    )
            except Exception as exc:
                logger.debug("Lever direct lookup failed for %s: %s", url, exc)

        # Ashby: jobs.ashbyhq.com/<board>/<posting_id>
        if _ASHBY_HOST_RE.match(host) and len(segments) >= 2:
            board, posting_id = segments[0], segments[1]
            try:
                resp = await self._http.get(
                    f"https://api.ashbyhq.com/posting-api/job-board/{board}"
                )
                if resp.status_code == 200:
                    jobs = (resp.json() or {}).get("jobs") or []
                    found = next((j for j in jobs if str(j.get("id")) == posting_id), None)
                    if found:
                        desc = (
                            str(found["descriptionPlain"]).strip()
                            if found.get("descriptionPlain")
                            else html_to_text(found.get("descriptionHtml"))
                        )
                        return ExtractedJobUrlData(
                            fetched=True,
                            partial=False,
                            source_method="ats_api",
                            job_url=found.get("jobUrl") or url,
                            company_name=_humanize_slug(board),
                            job_title=str(found.get("title") or "").strip() or None,
                            location_summary=found.get("location"),
                            work_mode=_normalize_work_mode(found.get("workplaceType")),
                            job_description=desc,
                        )
            except Exception as exc:
                logger.debug("Ashby direct lookup failed for %s: %s", url, exc)

        return None

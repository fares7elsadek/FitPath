from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
import re
import xml.etree.ElementTree as ET

from app.modules.sources.domain.entities.posting_dto import EmploymentType, WorkMode
from app.modules.sources.domain.providers.base import ProviderPayloadError

_UNSAFE_XML_DECL_RE = re.compile(r"<!\s*(?:DOCTYPE|ENTITY)\b", re.IGNORECASE)
_HTML_DOC_RE = re.compile(r"^\s*(?:<!doctype\s+html\b|<html\b)", re.IGNORECASE)


def parse_xml_safely(raw_xml: str | bytes, *, provider_label: str) -> ET.Element:
    """Parse an XML document safely without external entity or DTD expansion."""
    text = raw_xml.decode("utf-8", errors="replace") if isinstance(raw_xml, bytes) else raw_xml
    stripped = text.lstrip("\ufeff \t\r\n")
    if not stripped:
        raise ProviderPayloadError(f"Empty XML response from {provider_label}.")

    if _HTML_DOC_RE.match(stripped):
        raise ProviderPayloadError(
            f"{provider_label} returned HTML instead of XML (public feed may be disabled or unavailable)."
        )

    if _UNSAFE_XML_DECL_RE.search(stripped):
        raise ProviderPayloadError(
            f"Unsafe XML declaration (DOCTYPE/ENTITY) rejected from {provider_label}."
        )

    try:
        return ET.fromstring(stripped)
    except ET.ParseError as exc:
        raise ProviderPayloadError(f"Malformed XML from {provider_label}: {exc}") from exc


def local_tag(tag: str) -> str:
    """Return the unqualified local name of an ElementTree tag."""
    if "}" in tag:
        return tag.rsplit("}", 1)[1]
    return tag


def child_text(parent: ET.Element, *tag_names: str) -> str | None:
    """Find the first direct child matching any local tag name and return stripped text."""
    wanted = {name.lower() for name in tag_names}
    for child in parent:
        if local_tag(child.tag).lower() in wanted:
            text = (child.text or "").strip()
            if text:
                return text
    return None


def find_children(parent: ET.Element, *tag_names: str) -> list[ET.Element]:
    """Return all direct children matching any of the local tag names."""
    wanted = {name.lower() for name in tag_names}
    return [child for child in parent if local_tag(child.tag).lower() in wanted]


def parse_flexible_datetime(raw: str | None) -> datetime | None:
    """Parse ISO-8601 (date or datetime), RFC-2822, or 'YYYY-MM-DD HH:MM:SS UTC' timestamps."""
    if not raw:
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None

    # Normalize trailing " UTC" (used by some Recruitee endpoints)
    iso_candidate = cleaned
    if iso_candidate.endswith(" UTC"):
        iso_candidate = iso_candidate[:-4].replace(" ", "T") + "+00:00"
    elif iso_candidate.endswith("Z"):
        iso_candidate = iso_candidate[:-1] + "+00:00"

    try:
        dt = datetime.fromisoformat(iso_candidate)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        return dt
    except ValueError:
        pass

    # RFC-2822 (RSS <pubDate>)
    try:
        dt = parsedate_to_datetime(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        return dt
    except (TypeError, ValueError):
        return None


def map_employment_type(raw: str | None) -> EmploymentType | None:
    """Map common ATS employment type / commitment / schedule labels to EmploymentType."""
    if not raw:
        return None
    low = raw.strip().lower().replace("-", "_").replace(" ", "_")
    if not low:
        return None
    if any(
        token in low
        for token in ("intern", "trainee", "werkstudent", "working_student", "apprentice")
    ):
        return EmploymentType.INTERNSHIP
    if any(token in low for token in ("contract", "freelance", "consultant", "independent")):
        return EmploymentType.CONTRACT
    if "part" in low:
        return EmploymentType.PART_TIME
    if "temp" in low or "seasonal" in low or "fixed_term" in low:
        return EmploymentType.TEMPORARY
    if any(token in low for token in ("full", "permanent", "regular")):
        return EmploymentType.FULL_TIME
    return None


def map_work_mode(raw: str | None) -> WorkMode | None:
    """Map common ATS workplace type strings to WorkMode."""
    if not raw:
        return None
    low = raw.strip().lower().replace("-", "_").replace(" ", "_")
    if not low:
        return None
    if "hybrid" in low or "partial" in low:
        return WorkMode.HYBRID
    if any(token in low for token in ("remote", "fully", "telecommute", "anywhere")):
        return WorkMode.REMOTE
    if low in {"onsite", "on_site", "in_office", "none"} or "on_site" in low or "onsite" in low:
        return WorkMode.ONSITE
    return None

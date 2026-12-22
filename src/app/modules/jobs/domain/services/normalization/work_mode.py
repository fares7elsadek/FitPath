import re

from app.modules.jobs.domain.services.normalization.location import ParsedLocation
from app.modules.sources.domain.entities.posting_dto import WorkMode

_HYBRID_RE = re.compile(
    r"\b(?:hybrid|(?:\d|one|two|three|four)\s+days?\s+(?:a|per)\s+week\s+in\s+(?:the\s+)?office|partial(?:ly)?\s+remote)\b",
    re.IGNORECASE,
)
_REMOTE_STRONG_RE = re.compile(
    r"\b(?:100%\s*remote|fully\s+remote|remote[-\s]?first|work\s+from\s+anywhere|remote\s+position|remote\s+role)\b",
    re.IGNORECASE,
)
_ONSITE_RE = re.compile(
    r"\b(?:on[-\s]?site|in[-\s]?office\s+role|in[-\s]?person\s+role|full[-\s]?time\s+in\s+(?:our|the)\s+office)\b",
    re.IGNORECASE,
)


def infer_work_mode(
    *,
    provider_work_mode: WorkMode | None,
    parsed_locations: list[ParsedLocation],
    title: str,
    description_text: str,
) -> tuple[WorkMode | None, str]:
    """Return ``(work_mode, source)`` where ``source`` is ``'provider'`` or ``'inferred'``."""
    if provider_work_mode is not None:
        return provider_work_mode, "provider"

    # 1. Check title & raw locations for explicit mode hints
    combined_header = " ".join([title, *(loc.raw for loc in parsed_locations)])
    if _HYBRID_RE.search(combined_header):
        return WorkMode.HYBRID, "inferred"
    if parsed_locations and all(loc.is_remote for loc in parsed_locations):
        return WorkMode.REMOTE, "inferred"
    if _ONSITE_RE.search(combined_header):
        return WorkMode.ONSITE, "inferred"

    # 2. Check description text
    if description_text:
        if _HYBRID_RE.search(description_text):
            return WorkMode.HYBRID, "inferred"
        if _REMOTE_STRONG_RE.search(description_text):
            return WorkMode.REMOTE, "inferred"
        if _ONSITE_RE.search(description_text):
            return WorkMode.ONSITE, "inferred"

    # 3. If any location is marked remote alongside physical locations, treat as hybrid
    if any(loc.is_remote for loc in parsed_locations):
        return WorkMode.HYBRID, "inferred"

    return None, "inferred"

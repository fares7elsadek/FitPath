from dataclasses import dataclass
from enum import StrEnum
import re
import unicodedata


class SeniorityLevel(StrEnum):
    INTERN = "intern"
    JUNIOR = "junior"
    MID = "mid"
    SENIOR = "senior"
    STAFF = "staff"
    PRINCIPAL = "principal"
    LEAD = "lead"
    MANAGER = "manager"
    DIRECTOR = "director"
    HEAD_OF = "head_of"


@dataclass(frozen=True, slots=True)
class NormalizedTitle:
    normalized: str
    seniority: SeniorityLevel | None
    base_title: str


# Gender/legal markers common in European & international postings
_GENDER_MARKER_RE = re.compile(
    r"""
    (?:
        \(\s*(?:[mwfdxgn](?:\s*[/|,-]\s*[mwfdxgn]){1,3}|all\s+genders?|any\s+gender|he/she/they|she/he/they|h/f|f/h|gn)\s*\)
        | \[\s*(?:[mwfdxgn](?:\s*[/|,-]\s*[mwfdxgn]){1,3}|all\s+genders?|h/f|f/h)\s*\]
        | (?<!\w)(?:m/w/d|w/m/d|f/m/d|m/f/d|f/m/x|m/f/x|d/f/m|d/m/w|h/f|f/h)(?!\w)
    )
    """,
    re.IGNORECASE | re.VERBOSE,
)

# Trailing location / work mode tags after separators: " - Berlin", " | Remote", " (EMEA)"
_TRAILING_TAG_RE = re.compile(
    r"""
    (?:
        \s*[-–—|]\s*(?:remote|hybrid|on[-\s]?site|onsite|emea|europe|eu|us|usa|uk|dach|global|worldwide|germany|berlin|munich|münchen|london|amsterdam|paris|cairo|dubai|new\s+york|san\s+francisco)(?:\s*[/,-]\s*[a-z\s]+)?\s*$
        | \s*\(\s*(?:remote|hybrid|on[-\s]?site|onsite|emea|europe|eu|us|usa|uk|dach|global|worldwide|germany|berlin|munich|münchen|london|amsterdam|paris|cairo|dubai)(?:\s*[/,-]\s*[a-z\s]+)?\s*\)\s*$
    )
    """,
    re.IGNORECASE | re.VERBOSE,
)

# Ordered abbreviation expansions
_ABBREVIATIONS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bsr\.?\b"), "senior"),
    (re.compile(r"\bjr\.?\b"), "junior"),
    (re.compile(r"\bswe\b"), "software engineer"),
    (re.compile(r"\bsde\b"), "software development engineer"),
    (re.compile(r"\b(?:eng|engr)\.?\b"), "engineer"),
    (re.compile(r"\bdev\b"), "developer"),
    (re.compile(r"\bback[-\s]+end\b"), "backend"),
    (re.compile(r"\bfront[-\s]+end\b"), "frontend"),
    (re.compile(r"\bfull[-\s]*stack\b"), "full stack"),
    (re.compile(r"\bmid[-\s]+level\b"), "mid"),
    (re.compile(r"\bentry[-\s]+level\b"), "junior"),
)

# Seniority detection ordered from highest/most-specific to lowest
_SENIORITY_PATTERNS: tuple[tuple[re.Pattern[str], SeniorityLevel], ...] = (
    (re.compile(r"\b(?:head\s+of|vp\s+of|vice\s+president|cto|cio|chief\s+\w+\s+officer)\b"), SeniorityLevel.HEAD_OF),
    (re.compile(r"\bdirector\b"), SeniorityLevel.DIRECTOR),
    (re.compile(r"\b(?:engineering\s+manager|software\s+manager|tech(?:nical)?\s+manager|manager)\b"), SeniorityLevel.MANAGER),
    (re.compile(r"\b(?:principal|distinguished|fellow)\b"), SeniorityLevel.PRINCIPAL),
    (re.compile(r"(?<!technical\s)\bstaff\b"), SeniorityLevel.STAFF),
    (re.compile(r"\b(?:tech(?:nical)?\s+lead|team\s+lead|lead\s+engineer|lead\s+developer|lead\s+backend|lead\s+software|engineering\s+lead|\blead\b)\b"), SeniorityLevel.LEAD),
    (re.compile(r"\bsenior\b"), SeniorityLevel.SENIOR),
    (re.compile(r"\b(?:intern|internship|working\s+student|werkstudent|co-?op|trainee)\b"), SeniorityLevel.INTERN),
    (re.compile(r"\b(?:junior|graduate|new\s+grad|associate\s+(?:software|backend|frontend|engineer|developer))\b"), SeniorityLevel.JUNIOR),
    (re.compile(r"\b(?:mid|intermediate)\b"), SeniorityLevel.MID),
)

_SENIORITY_STRIP_RE = re.compile(
    r"\b(?:head\s+of|director\s+of|director|principal|staff|tech(?:nical)?\s+lead|team\s+lead|lead|senior|junior|mid|intermediate|intern|internship|working\s+student|werkstudent|graduate|associate)\b"
)

_NON_WORD_RE = re.compile(r"[^\w+#]+")
_MULTI_SPACE_RE = re.compile(r"\s+")


def normalize_title(raw: str) -> NormalizedTitle:
    """Normalize a job title for matching and extract its seniority level."""
    text = unicodedata.normalize("NFKC", raw).strip().lower()
    if not text:
        return NormalizedTitle(normalized="", seniority=None, base_title="")

    # 1. Strip gender/legal markers
    text = _GENDER_MARKER_RE.sub(" ", text)

    # 2. Repeatedly strip trailing location / mode tags
    for _ in range(3):
        updated = _TRAILING_TAG_RE.sub("", text).strip()
        if updated == text:
            break
        text = updated

    # 3. Expand abbreviations
    for pattern, replacement in _ABBREVIATIONS:
        text = pattern.sub(replacement, text)

    # 4. Normalize punctuation (preserving c++ / c#)
    text = text.replace("/", " ").replace("-", " ")
    text = _NON_WORD_RE.sub(" ", text)
    normalized = _MULTI_SPACE_RE.sub(" ", text).strip()

    # 5. Extract seniority
    seniority: SeniorityLevel | None = None
    for pattern, level in _SENIORITY_PATTERNS:
        if pattern.search(normalized):
            seniority = level
            break

    # 6. Base title without seniority token (useful for specialty comparison)
    base = _MULTI_SPACE_RE.sub(" ", _SENIORITY_STRIP_RE.sub(" ", normalized)).strip()

    return NormalizedTitle(
        normalized=normalized,
        seniority=seniority,
        base_title=base or normalized,
    )

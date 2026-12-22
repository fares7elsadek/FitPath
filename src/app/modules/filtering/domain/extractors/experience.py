from dataclasses import dataclass
import re

from app.modules.filtering.domain.extractors.sections import JobSections


@dataclass(frozen=True, slots=True)
class ExperienceFacts:
    min_years: int | None = None
    max_years: int | None = None
    evidence: str | None = None
    from_section: str | None = None


_WORD_TO_NUM: dict[str, int] = {
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
}

# Matches numeric or word-number year expressions like:
# "3+ years", "3-5 years", "3 to 5 years", "at least 3 years", "minimum of three years",
# "over 3 years", "3 Jahre"
_YEARS_RE = re.compile(
    r"""
    (?:
        (?:at\s+least|minimum\s+(?:of\s+)?|min\.?\s+|over|more\s+than|mindestens|über)?\s*
        (?P<num1>\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)
        \s*(?:(?:\+)|(?:(?:-|–|—|\bto\b|\bbis\b)\s*(?P<num2>\d{1,2})))?
        \s*(?:\+\s*)?
        (?:years?|yrs?|jahre?n?)
    )
    """,
    re.IGNORECASE | re.VERBOSE,
)

_EXPERIENCE_CUE_RE = re.compile(
    r"\b(?:experience|professional|commercial|industry|hands[-\s]?on|working\s+(?:with|as|in)|building|developing|software|backend|engineering|production|erfahrung|berufserfahrung)\b",
    re.IGNORECASE,
)

_COMPANY_AGE_NOISE_RE = re.compile(
    r"\b(?:founded|in\s+business|company\s+history|of\s+innovation|of\s+growth|years\s+ago|years\s+old|for\s+over\s+\d+\s+years\s+we)\b",
    re.IGNORECASE,
)

_CORE_ROLE_CUE_RE = re.compile(
    r"\b(?:software|backend|back[-\s]?end|engineering|developer|development|python|java|go|golang|node|ruby|php|api|distributed|production)\b",
    re.IGNORECASE,
)

_SENTENCE_SPLIT_RE = re.compile(r"(?:[\n•▪◦]+|(?<=[.!?])\s+)")


def _parse_num(token: str) -> int | None:
    low = token.strip().lower()
    if low.isdigit():
        val = int(low)
        return val if 1 <= val <= 20 else None
    return _WORD_TO_NUM.get(low)


def _extract_from_text(text: str, section_name: str) -> ExperienceFacts:
    core_matches: list[tuple[int, int | None, str]] = []
    other_matches: list[tuple[int, int | None, str]] = []

    for sentence in _SENTENCE_SPLIT_RE.split(text):
        clean = " ".join(sentence.split()).strip()
        if not clean or len(clean) < 8:
            continue
        if _COMPANY_AGE_NOISE_RE.search(clean):
            continue
        if section_name != "requirements" and not _EXPERIENCE_CUE_RE.search(clean):
            continue

        for match in _YEARS_RE.finditer(clean):
            n1 = _parse_num(match.group("num1"))
            if n1 is None:
                continue
            n2_raw = match.group("num2")
            n2 = _parse_num(n2_raw) if n2_raw else None
            if n2 is not None and n2 < n1:
                n2 = None
            snippet = clean[:220]
            if _CORE_ROLE_CUE_RE.search(clean):
                core_matches.append((n1, n2, snippet))
            else:
                other_matches.append((n1, n2, snippet))

    candidates = core_matches or other_matches
    if not candidates:
        return ExperienceFacts()

    # Use minimum lower bound among matched requirements (avoid false rejections)
    chosen = min(candidates, key=lambda item: item[0])
    return ExperienceFacts(
        min_years=chosen[0],
        max_years=chosen[1],
        evidence=chosen[2],
        from_section=section_name,
    )


def extract_experience(sections: JobSections) -> ExperienceFacts:
    """Extract required minimum years of experience from the requirements section."""
    if sections.has_explicit_sections and sections.requirements:
        return _extract_from_text(sections.requirements, "requirements")
    # Fallback when description has no explicit headings: scan full text minus nice-to-have
    return _extract_from_text(sections.full_text, "full_text")

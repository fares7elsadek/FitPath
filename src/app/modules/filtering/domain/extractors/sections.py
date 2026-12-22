from dataclasses import dataclass
import re

from selectolax.lexbor import LexborHTMLParser


@dataclass(frozen=True, slots=True)
class JobSections:
    about: str
    responsibilities: str
    requirements: str
    nice_to_have: str
    benefits: str
    full_text: str
    has_explicit_sections: bool


_SECTION_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "nice_to_have",
        re.compile(
            r"\b(?:nice\s+to\s+have|bonus\s+points?|preferred\s+qualifications?|preferred|pluses?|a\s+plus|ideally|extra\s+credit|good\s+to\s+have|desirable|wünschenswert|von\s+vorteil)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "requirements",
        re.compile(
            r"\b(?:requirements?|qualifications?|what\s+you(?:'ll|\s+will)?\s+bring|what\s+we(?:'re|\s+are)\s+looking\s+for|you\s+have|your\s+profile|must\s+haves?|about\s+you|who\s+you\s+are|skills?\s+(?:&|and)\s+experience|minimum\s+qualifications?|was\s+du\s+mitbringst|dein\s+profil|anforderungen)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "responsibilities",
        re.compile(
            r"\b(?:responsibilities|what\s+you(?:'ll|\s+will)?\s+do|your\s+role|the\s+role|key\s+responsibilities|in\s+this\s+role|deine\s+aufgaben|aufgaben)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "benefits",
        re.compile(
            r"\b(?:what\s+we\s+offer|benefits?|perks?|why\s+join\s+us|why\s+us|compensation|wir\s+bieten|unsere\s+benefits)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "about",
        re.compile(
            r"\b(?:about\s+us|about\s+the\s+(?:company|team)|who\s+we\s+are|our\s+mission|company\s+overview|über\s+uns)\b",
            re.IGNORECASE,
        ),
    ),
)


def _classify_heading(text: str) -> str | None:
    cleaned = text.strip().rstrip(":").strip()
    if not cleaned or len(cleaned) > 90:
        return None
    for bucket, pattern in _SECTION_PATTERNS:
        if pattern.search(cleaned):
            return bucket
    return None


def _split_from_html(html: str) -> JobSections | None:
    tree = LexborHTMLParser(html)
    buckets: dict[str, list[str]] = {
        "about": [],
        "responsibilities": [],
        "requirements": [],
        "nice_to_have": [],
        "benefits": [],
    }
    current = "about"
    found_sections = 0

    body = tree.body or tree.root
    if body is None:
        return None

    for node in body.css("h1, h2, h3, h4, h5, h6, p, li, div"):
        tag = (node.tag or "").lower()
        # Avoid double-counting parent divs that wrap paragraphs/lists
        if tag == "div" and node.css_first("p, li, h1, h2, h3, h4, h5, h6"):
            continue
        text = " ".join((node.text(separator=" ", strip=True) or "").split())
        if not text:
            continue

        is_heading_tag = tag in {"h1", "h2", "h3", "h4", "h5", "h6"}
        is_strong_line = False
        if tag == "p" and len(text) <= 80:
            strong = node.css_first("strong, b")
            if strong is not None:
                strong_text = " ".join((strong.text(separator=" ", strip=True) or "").split())
                is_strong_line = strong_text == text

        if is_heading_tag or is_strong_line:
            maybe_section = _classify_heading(text)
            if maybe_section is not None:
                current = maybe_section
                found_sections += 1
                continue

        buckets[current].append(text)

    if found_sections == 0:
        return None

    full_text = "\n".join(
        part
        for part in [
            "\n".join(buckets["about"]),
            "\n".join(buckets["responsibilities"]),
            "\n".join(buckets["requirements"]),
            "\n".join(buckets["nice_to_have"]),
            "\n".join(buckets["benefits"]),
        ]
        if part
    )
    req_text = "\n".join(buckets["requirements"])
    return JobSections(
        about="\n".join(buckets["about"]),
        responsibilities="\n".join(buckets["responsibilities"]),
        requirements=req_text or full_text,
        nice_to_have="\n".join(buckets["nice_to_have"]),
        benefits="\n".join(buckets["benefits"]),
        full_text=full_text,
        has_explicit_sections=bool(req_text),
    )


def _split_from_text(text: str) -> JobSections:
    buckets: dict[str, list[str]] = {
        "about": [],
        "responsibilities": [],
        "requirements": [],
        "nice_to_have": [],
        "benefits": [],
    }
    current = "about"
    found_sections = 0

    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        # Plain-text heading heuristic: short line without trailing sentence period
        if len(line) <= 80 and not line.endswith("."):
            maybe = _classify_heading(line)
            if maybe is not None:
                current = maybe
                found_sections += 1
                continue
        buckets[current].append(line)

    req_text = "\n".join(buckets["requirements"])
    return JobSections(
        about="\n".join(buckets["about"]),
        responsibilities="\n".join(buckets["responsibilities"]),
        requirements=req_text or text,
        nice_to_have="\n".join(buckets["nice_to_have"]),
        benefits="\n".join(buckets["benefits"]),
        full_text=text,
        has_explicit_sections=found_sections > 0 and bool(req_text),
    )


def split_sections(*, description_html: str | None, description_text: str) -> JobSections:
    """Split a job description into semantic sections (requirements vs nice-to-have vs benefits)."""
    if description_html:
        html_sections = _split_from_html(description_html)
        if html_sections is not None:
            return html_sections
    return _split_from_text(description_text or "")

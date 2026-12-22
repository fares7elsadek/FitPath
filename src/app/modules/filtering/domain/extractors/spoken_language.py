from dataclasses import dataclass
import re

from app.modules.filtering.domain.extractors.sections import JobSections
from app.modules.filtering.domain.taxonomy.loader import TaxonomyBundle, load_taxonomy

_SENTENCE_SPLIT_RE = re.compile(r"(?:[\n•▪◦]+|(?<=[.!?])\s+)")

_REQUIRED_CUE_RE = re.compile(
    r"""
    \b(?:
        fluent|fluency|native|bilingual|proficient|proficiency|business[-\s]?fluent|
        working\s+proficiency|full\s+professional|excellent\s+(?:command|knowledge|written|verbal)|
        strong\s+(?:written|verbal|communication)|
        required|mandatory|must\s+(?:speak|be\s+fluent|have)|
        c1|c2|b2|
        fließend|fliessend|verhandlungssicher|muttersprache|sehr\s+gute\s+\w*kenntnisse|
        erforderlich|vorausgesetzt
    )\b
    """,
    re.IGNORECASE | re.VERBOSE,
)

_OPTIONAL_CUE_RE = re.compile(
    r"""
    \b(?:
        plus|bonus|nice\s+to\s+have|preferred|advantage|optional|helpful|beneficial|
        not\s+required|no\s+\w+\s+required|wünschenswert|von\s+vorteil|kein\s+muss
    )\b
    """,
    re.IGNORECASE | re.VERBOSE,
)


@dataclass(frozen=True, slots=True)
class SpokenLanguageFacts:
    required: tuple[str, ...] = ()
    preferred: tuple[str, ...] = ()
    evidence: dict[str, str] | None = None


def extract_spoken_languages(
    sections: JobSections,
    *,
    taxonomy: TaxonomyBundle | None = None,
) -> SpokenLanguageFacts:
    """Detect required vs preferred spoken languages (e.g. fluent German required)."""
    tax = taxonomy or load_taxonomy()
    required: set[str] = set()
    preferred: set[str] = set()
    evidence: dict[str, str] = {}

    req_text = sections.requirements if sections.has_explicit_sections else sections.full_text
    for raw_sentence in _SENTENCE_SPLIT_RE.split(req_text):
        sentence = " ".join(raw_sentence.split()).strip()
        if not sentence or len(sentence) < 5:
            continue

        matched_langs = [
            spec.id
            for spec in tax.spoken_languages
            if any(pat.search(sentence) for pat in spec.patterns)
        ]
        if not matched_langs:
            continue

        if _OPTIONAL_CUE_RE.search(sentence):
            preferred.update(matched_langs)
            continue

        if _REQUIRED_CUE_RE.search(sentence):
            for lid in matched_langs:
                required.add(lid)
                evidence.setdefault(lid, sentence[:240])

    # Any language appearing ONLY in nice_to_have is preferred, never required
    if sections.nice_to_have:
        for spec in tax.spoken_languages:
            if spec.id not in required and any(
                pat.search(sections.nice_to_have) for pat in spec.patterns
            ):
                preferred.add(spec.id)

    preferred -= required
    return SpokenLanguageFacts(
        required=tuple(sorted(required)),
        preferred=tuple(sorted(preferred)),
        evidence=evidence or None,
    )

from dataclasses import dataclass
import re

from app.modules.filtering.domain.taxonomy.loader import TaxonomyBundle, load_taxonomy

_SENTENCE_SPLIT_RE = re.compile(r"(?:[\n•▪◦]+|(?<=[.!?])\s+)")


@dataclass(frozen=True, slots=True)
class VisaRelocationFacts:
    visa_positive: tuple[str, ...] = ()
    relocation_positive: tuple[str, ...] = ()
    negative: tuple[str, ...] = ()

    @property
    def has_positive(self) -> bool:
        return bool(self.visa_positive or self.relocation_positive)

    @property
    def has_negative(self) -> bool:
        return bool(self.negative)


def extract_visa_relocation(
    description_text: str,
    *,
    taxonomy: TaxonomyBundle | None = None,
) -> VisaRelocationFacts:
    """Detect visa sponsorship and relocation signals at sentence level.

    Negative patterns are checked before positive patterns on each sentence so
    phrases like "we do not provide visa sponsorship" are never counted as positive.
    """
    tax = taxonomy or load_taxonomy()
    if not description_text:
        return VisaRelocationFacts()

    visa_pos: list[str] = []
    reloc_pos: list[str] = []
    negatives: list[str] = []

    for raw_sentence in _SENTENCE_SPLIT_RE.split(description_text):
        sentence = " ".join(raw_sentence.split()).strip()
        if not sentence or len(sentence) < 6:
            continue
        snippet = sentence[:240]

        is_neg = any(p.search(sentence) for p in tax.visa_negative) or any(
            p.search(sentence) for p in tax.relocation_negative
        )
        if is_neg:
            negatives.append(snippet)
            continue

        if any(p.search(sentence) for p in tax.visa_positive):
            visa_pos.append(snippet)
        if any(p.search(sentence) for p in tax.relocation_positive):
            reloc_pos.append(snippet)

    return VisaRelocationFacts(
        visa_positive=tuple(visa_pos[:5]),
        relocation_positive=tuple(reloc_pos[:5]),
        negative=tuple(negatives[:5]),
    )

from typing import ClassVar

from app.modules.filtering.domain.entities.filter_entity import (
    FilterProfile,
    RuleOutcome,
    RuleResult,
)
from app.modules.filtering.domain.extractors import ExtractedFacts
from app.modules.filtering.domain.rules.base import JobView


class SpokenLanguageRule:
    id: ClassVar[str] = "spoken_language"

    def evaluate(
        self,
        job: JobView,
        facts: ExtractedFacts,
        profile: FilterProfile,
    ) -> RuleResult:
        _ = job
        required = list(facts.spoken_languages.required)
        if not required:
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.SKIP,
                message="No mandatory spoken language requirement detected.",
            )

        known = {lang.strip().lower() for lang in profile.known_languages if lang.strip()}
        missing = [lang for lang in required if lang.lower() not in known]

        if missing:
            evidence_map = facts.spoken_languages.evidence or {}
            first_evidence = evidence_map.get(missing[0])
            missing_fmt = ", ".join(lang.capitalize() for lang in missing)
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.REJECT,
                message=f"Requires spoken language(s) you don't list: {missing_fmt}.",
                evidence=first_evidence,
            )

        req_fmt = ", ".join(lang.capitalize() for lang in required)
        return RuleResult(
            rule=self.id,
            outcome=RuleOutcome.PASS,
            message=f"Required spoken language(s) satisfied: {req_fmt}.",
        )

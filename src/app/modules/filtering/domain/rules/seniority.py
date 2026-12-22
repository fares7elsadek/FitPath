from typing import ClassVar

from app.modules.filtering.domain.entities.filter_entity import (
    FilterProfile,
    RuleOutcome,
    RuleResult,
)
from app.modules.filtering.domain.extractors import ExtractedFacts
from app.modules.filtering.domain.rules.base import JobView


class SeniorityRule:
    id: ClassVar[str] = "seniority"

    def evaluate(
        self,
        job: JobView,
        facts: ExtractedFacts,
        profile: FilterProfile,
    ) -> RuleResult:
        _ = facts
        if not job.seniority:
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.PASS,
                message="No excluded seniority level in title.",
            )

        excluded = {s.strip().lower() for s in profile.excluded_seniority}
        if job.seniority.lower() in excluded:
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.REJECT,
                message=f"Seniority '{job.seniority}' is in your excluded list.",
                evidence=job.title,
            )

        return RuleResult(
            rule=self.id,
            outcome=RuleOutcome.PASS,
            message=f"Seniority '{job.seniority}' is allowed.",
            evidence=job.title,
        )

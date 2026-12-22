from typing import ClassVar

from app.modules.filtering.domain.entities.filter_entity import (
    FilterProfile,
    RuleOutcome,
    RuleResult,
)
from app.modules.filtering.domain.extractors import ExtractedFacts
from app.modules.filtering.domain.rules.base import JobView


class EmploymentTypeRule:
    id: ClassVar[str] = "employment_type"

    def evaluate(
        self,
        job: JobView,
        facts: ExtractedFacts,
        profile: FilterProfile,
    ) -> RuleResult:
        _ = facts
        if not job.employment_type:
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.SKIP,
                message="Employment type not specified.",
            )

        excluded = {e.strip().lower() for e in profile.excluded_employment_types}
        if job.employment_type.lower() in excluded:
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.REJECT,
                message=f"Employment type '{job.employment_type}' is excluded.",
            )

        return RuleResult(
            rule=self.id,
            outcome=RuleOutcome.PASS,
            message=f"Employment type '{job.employment_type}' is accepted.",
        )

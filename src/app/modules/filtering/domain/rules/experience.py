from typing import ClassVar

from app.modules.filtering.domain.entities.filter_entity import (
    FilterProfile,
    RuleOutcome,
    RuleResult,
)
from app.modules.filtering.domain.extractors import ExtractedFacts
from app.modules.filtering.domain.rules.base import JobView


class ExperienceRule:
    id: ClassVar[str] = "experience"

    def evaluate(
        self,
        job: JobView,
        facts: ExtractedFacts,
        profile: FilterProfile,
    ) -> RuleResult:
        _ = job
        min_years = facts.experience.min_years
        if min_years is None:
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.UNKNOWN,
                message="No minimum years of experience detected in requirements.",
            )

        max_allowed = profile.years_of_experience + profile.experience_tolerance_years
        if min_years > max_allowed:
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.REJECT,
                message=(
                    f"Requires {min_years}+ years of experience; you have "
                    f"{profile.years_of_experience} (tolerance +{profile.experience_tolerance_years})."
                ),
                evidence=facts.experience.evidence,
            )

        return RuleResult(
            rule=self.id,
            outcome=RuleOutcome.PASS,
            message=(
                f"Requires {min_years}+ years (within your {profile.years_of_experience} "
                f"+ {profile.experience_tolerance_years} tolerance)."
            ),
            evidence=facts.experience.evidence,
        )

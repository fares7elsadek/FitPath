import re
from typing import ClassVar

from app.modules.filtering.domain.entities.filter_entity import (
    FilterProfile,
    RuleOutcome,
    RuleResult,
)
from app.modules.filtering.domain.extractors import ExtractedFacts
from app.modules.filtering.domain.rules.base import JobView
from app.modules.filtering.domain.taxonomy.loader import TaxonomyBundle, load_taxonomy


class RoleRelevanceRule:
    id: ClassVar[str] = "role_relevance"

    def __init__(self, taxonomy: TaxonomyBundle | None = None) -> None:
        self._taxonomy = taxonomy or load_taxonomy()

    def evaluate(
        self,
        job: JobView,
        facts: ExtractedFacts,
        profile: FilterProfile,
    ) -> RuleResult:
        _ = facts
        title_check = f"{job.title} {job.title_normalized}".lower()

        # 1. Explicit user exclude title keywords always win
        for kw in profile.exclude_title_keywords:
            cleaned = kw.strip().lower()
            if cleaned and re.search(rf"\b{re.escape(cleaned)}\b", title_check):
                return RuleResult(
                    rule=self.id,
                    outcome=RuleOutcome.REJECT,
                    message=f"Title matches excluded keyword '{kw.strip()}'.",
                    evidence=job.title,
                )

        # 2. Explicit user include title keywords
        for kw in profile.include_title_keywords:
            cleaned = kw.strip().lower()
            if cleaned and re.search(rf"\b{re.escape(cleaned)}\b", title_check):
                return RuleResult(
                    rule=self.id,
                    outcome=RuleOutcome.PASS,
                    message=f"Title matches included keyword '{kw.strip()}'.",
                    evidence=job.title,
                )

        # 3. Role family matching
        matched_families: list[str] = []
        for family in self._taxonomy.role_families:
            if any(pat.search(title_check) for pat in family.patterns):
                matched_families.append(family.id)

        target_set = {f.strip().lower() for f in profile.target_role_families}
        if matched_families:
            matching_targets = [f for f in matched_families if f in target_set]
            if matching_targets:
                return RuleResult(
                    rule=self.id,
                    outcome=RuleOutcome.PASS,
                    message=f"Matches target role family: {', '.join(matching_targets)}.",
                    evidence=job.title,
                )
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.REJECT,
                message=(
                    f"Matches non-target engineering role ({', '.join(matched_families)}); "
                    f"your targets: {', '.join(sorted(target_set)) or 'none'}."
                ),
                evidence=job.title,
            )

        # 4. Non-engineering roles (accountant, sales, HR, designer, etc.)
        for pat in self._taxonomy.non_engineering_patterns:
            if pat.search(title_check):
                return RuleResult(
                    rule=self.id,
                    outcome=RuleOutcome.REJECT,
                    message="Non-engineering role detected from job title.",
                    evidence=job.title,
                )

        # 5. Department hint for generic titles like "Engineer II"
        dept_low = (job.department or "").strip().lower()
        if dept_low:
            if any(d in dept_low for d in self._taxonomy.non_engineering_departments):
                return RuleResult(
                    rule=self.id,
                    outcome=RuleOutcome.REJECT,
                    message=f"Department '{job.department}' is non-engineering.",
                    evidence=f"Department: {job.department}",
                )
            if any(d in dept_low for d in self._taxonomy.engineering_departments) and re.search(
                r"\b(?:engineer|developer|programmer|architect)\b", title_check
            ):
                return RuleResult(
                    rule=self.id,
                    outcome=RuleOutcome.PASS,
                    message=f"Engineering role inferred from department '{job.department}'.",
                    evidence=f"{job.title} ({job.department})",
                )

        return RuleResult(
            rule=self.id,
            outcome=RuleOutcome.UNKNOWN,
            message="Role title could not be confidently classified; marked for review.",
            evidence=job.title,
        )

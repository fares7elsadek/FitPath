from typing import ClassVar

from app.modules.filtering.domain.entities.filter_entity import (
    FilterProfile,
    RuleOutcome,
    RuleResult,
)
from app.modules.filtering.domain.extractors import ExtractedFacts
from app.modules.filtering.domain.rules.base import JobView
from app.modules.filtering.domain.taxonomy.loader import TaxonomyBundle, load_taxonomy


class TechStackRule:
    id: ClassVar[str] = "tech_stack"

    def __init__(self, taxonomy: TaxonomyBundle | None = None) -> None:
        self._taxonomy = taxonomy or load_taxonomy()

    def _expand_user_languages(self, profile: FilterProfile) -> set[str]:
        known_raw = {s.strip().lower() for s in profile.known_skills if s.strip()}
        langs: set[str] = set()
        for sid in known_raw:
            spec = self._taxonomy.skills_by_id.get(sid)
            if spec is None:
                langs.add(sid)
                continue
            if spec.category == "language":
                langs.add(spec.id)
            for imp in spec.implies:
                imp_spec = self._taxonomy.skills_by_id.get(imp)
                if imp_spec and imp_spec.category == "language":
                    langs.add(imp_spec.id)
        return langs

    def evaluate(
        self,
        job: JobView,
        facts: ExtractedFacts,
        profile: FilterProfile,
    ) -> RuleResult:
        user_langs = self._expand_user_languages(profile)
        if not user_langs:
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.SKIP,
                message="No known skills configured in your filter profile.",
            )

        title_langs = set(facts.skills.in_title_languages)
        req_langs = set(facts.skills.required_languages)

        # 1. Explicit primary language/framework in title (e.g. "Ruby on Rails Engineer")
        if title_langs and not (title_langs & user_langs):
            labels = [
                self._taxonomy.skills_by_id[s].label
                if s in self._taxonomy.skills_by_id
                else s
                for s in sorted(title_langs)
            ]
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.REJECT,
                message=f"Job title requires {', '.join(labels)}, which is not in your known skills.",
                evidence=job.title,
            )

        # 2. Required languages in requirements section have zero overlap with user's languages
        if req_langs and not (req_langs & user_langs):
            labels = [
                self._taxonomy.skills_by_id[s].label
                if s in self._taxonomy.skills_by_id
                else s
                for s in sorted(req_langs)
            ]
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.REJECT,
                message=(
                    f"Required languages ({', '.join(labels)}) do not overlap with your known languages."
                ),
                evidence=", ".join(labels),
            )

        overlap = (title_langs | req_langs) & user_langs
        if overlap:
            labels = [
                self._taxonomy.skills_by_id[s].label
                if s in self._taxonomy.skills_by_id
                else s
                for s in sorted(overlap)
            ]
            return RuleResult(
                rule=self.id,
                outcome=RuleOutcome.PASS,
                message=f"Matches your known language(s): {', '.join(labels)}.",
            )

        return RuleResult(
            rule=self.id,
            outcome=RuleOutcome.PASS,
            message="No conflicting programming language requirements detected.",
        )

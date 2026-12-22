from dataclasses import dataclass

from app.modules.filtering.domain.entities.filter_entity import (
    FilterProfile,
    RuleOutcome,
    RuleResult,
)
from app.modules.filtering.domain.extractors import ExtractedFacts, extract_all_facts
from app.modules.filtering.domain.rules.base import FilterRule, JobView
from app.modules.filtering.domain.rules.employment_type import EmploymentTypeRule
from app.modules.filtering.domain.rules.experience import ExperienceRule
from app.modules.filtering.domain.rules.location_work_mode import LocationAndWorkModeRule
from app.modules.filtering.domain.rules.role_relevance import RoleRelevanceRule
from app.modules.filtering.domain.rules.seniority import SeniorityRule
from app.modules.filtering.domain.rules.spoken_language import SpokenLanguageRule
from app.modules.filtering.domain.rules.tech_stack import TechStackRule
from app.modules.filtering.domain.taxonomy.loader import TaxonomyBundle, load_taxonomy
from app.modules.jobs.domain.entities.job_entity import FilterDecision

# Bump whenever rule logic or taxonomy changes so stale evaluations are swept automatically
RULES_VERSION = 2

# Only UNKNOWN on these critical rules escalates to needs_review;
# e.g., missing years of experience is informational and shouldn't block a clear match.
IMPORTANT_UNKNOWN_RULES = frozenset({"role_relevance", "location_and_work_mode"})


@dataclass(frozen=True, slots=True)
class EvaluationOutcome:
    decision: FilterDecision
    rule_results: list[RuleResult]
    extracted_facts: ExtractedFacts
    rules_version: int = RULES_VERSION


def build_default_rules(taxonomy: TaxonomyBundle | None = None) -> tuple[FilterRule, ...]:
    tax = taxonomy or load_taxonomy()
    return (
        RoleRelevanceRule(taxonomy=tax),
        SeniorityRule(),
        EmploymentTypeRule(),
        LocationAndWorkModeRule(),
        ExperienceRule(),
        TechStackRule(taxonomy=tax),
        SpokenLanguageRule(),
    )


def aggregate_decision(rule_results: list[RuleResult]) -> FilterDecision:
    if any(r.outcome == RuleOutcome.REJECT for r in rule_results):
        return FilterDecision.REJECTED
    if any(
        r.outcome == RuleOutcome.UNKNOWN and r.rule in IMPORTANT_UNKNOWN_RULES
        for r in rule_results
    ):
        return FilterDecision.NEEDS_REVIEW
    return FilterDecision.RELEVANT


def evaluate_job(
    *,
    job: JobView,
    profile: FilterProfile,
    description_html: str | None = None,
    taxonomy: TaxonomyBundle | None = None,
    rules: tuple[FilterRule, ...] | None = None,
) -> EvaluationOutcome:
    """Run deterministic fact extraction + all filter rules on a single job."""
    tax = taxonomy or load_taxonomy()
    facts = extract_all_facts(
        title=job.title,
        description_html=description_html,
        description_text=job.description_text,
        locations_parsed=job.locations_parsed,
        taxonomy=tax,
    )
    active_rules = rules if rules is not None else build_default_rules(tax)
    results = [rule.evaluate(job, facts, profile) for rule in active_rules]
    decision = aggregate_decision(results)
    return EvaluationOutcome(
        decision=decision,
        rule_results=results,
        extracted_facts=facts,
        rules_version=RULES_VERSION,
    )

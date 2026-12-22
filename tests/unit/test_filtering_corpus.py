import json
from pathlib import Path
from uuid import uuid4

from app.modules.filtering.domain.entities.filter_entity import FilterProfile
from app.modules.filtering.domain.rules.base import JobView
from app.modules.filtering.domain.rules.engine import evaluate_job
from app.modules.jobs.domain.entities.job_entity import FilterDecision
from app.modules.jobs.domain.services.normalization.location import (
    extract_country_codes,
    extract_location_keys,
    parse_locations,
)
from app.modules.jobs.domain.services.normalization.title import normalize_title
from app.modules.sources.domain.entities.posting_dto import RawLocation

_CORPUS_PATH = Path(__file__).resolve().parents[1] / "fixtures" / "jobs_corpus.json"


def test_golden_corpus_zero_false_rejects_and_exact_decisions() -> None:
    corpus = json.loads(_CORPUS_PATH.read_text(encoding="utf-8"))
    profile = FilterProfile(user_id=uuid4())

    false_rejects: list[str] = []
    mismatches: list[str] = []

    for item in corpus:
        nt = normalize_title(item["title"])
        parsed = parse_locations(
            [RawLocation(raw=item["location"], is_remote="remote" in item["location"].lower())]
        )
        view = JobView(
            title=item["title"],
            title_normalized=nt.normalized,
            seniority=nt.seniority.value if nt.seniority else None,
            work_mode=item["work_mode"],
            employment_type=item["employment_type"],
            department=item["department"],
            description_text=item["description_text"],
            locations_parsed=[p.model_dump() for p in parsed],
            location_keys=extract_location_keys(parsed),
            countries=extract_country_codes(parsed),
        )
        outcome = evaluate_job(job=view, profile=profile)
        expected = FilterDecision(item["expected_decision"])

        if expected != FilterDecision.REJECTED and outcome.decision == FilterDecision.REJECTED:
            reasons = [
                f"{r.rule}:{r.message}"
                for r in outcome.rule_results
                if r.outcome.value == "reject"
            ]
            false_rejects.append(f"{item['id']} -> {reasons}")

        if outcome.decision != expected:
            mismatches.append(
                f"{item['id']}: expected={expected.value} got={outcome.decision.value}"
            )

        if "expected_min_years" in item:
            assert outcome.extracted_facts.experience.min_years == item["expected_min_years"], (
                f"{item['id']}: expected min_years={item['expected_min_years']} "
                f"got={outcome.extracted_facts.experience.min_years}"
            )

    assert false_rejects == [], f"False rejects detected in golden corpus: {false_rejects}"
    assert mismatches == [], f"Decision mismatches in golden corpus: {mismatches}"

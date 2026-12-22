from uuid import uuid4

from app.modules.filtering.domain.entities.filter_entity import (
    FilterProfile,
    RuleOutcome,
    UnknownVisaPolicy,
)
from app.modules.filtering.domain.extractors.experience import extract_experience
from app.modules.filtering.domain.extractors.sections import split_sections
from app.modules.filtering.domain.extractors.skills import extract_skills
from app.modules.filtering.domain.extractors.spoken_language import extract_spoken_languages
from app.modules.filtering.domain.extractors.visa_relocation import extract_visa_relocation
from app.modules.filtering.domain.rules.base import JobView
from app.modules.filtering.domain.rules.engine import evaluate_job
from app.modules.filtering.domain.taxonomy.loader import load_taxonomy
from app.modules.jobs.domain.entities.job_entity import FilterDecision
from app.modules.jobs.domain.services.normalization.location import (
    extract_country_codes,
    extract_location_keys,
    parse_locations,
)
from app.modules.jobs.domain.services.normalization.title import normalize_title
from app.modules.sources.domain.entities.posting_dto import RawLocation


def _profile(**overrides: object) -> FilterProfile:
    base = FilterProfile(user_id=uuid4())
    for k, v in overrides.items():
        setattr(base, k, v)
    return base


def _job_view(
    *,
    title: str,
    location: str,
    description_text: str,
    work_mode: str | None = None,
    employment_type: str | None = "full_time",
    department: str | None = None,
) -> JobView:
    nt = normalize_title(title)
    parsed = parse_locations([RawLocation(raw=location, is_remote="remote" in location.lower())])
    return JobView(
        title=title,
        title_normalized=nt.normalized,
        seniority=nt.seniority.value if nt.seniority else None,
        work_mode=work_mode,
        employment_type=employment_type,
        department=department,
        description_text=description_text,
        locations_parsed=[p.model_dump() for p in parsed],
        location_keys=extract_location_keys(parsed),
        countries=extract_country_codes(parsed),
    )


def test_taxonomy_loads_cleanly() -> None:
    tax = load_taxonomy()
    assert "python" in tax.skills_by_id
    assert "ruby_on_rails" in tax.skills_by_id
    assert tax.skills_by_id["ruby_on_rails"].implies == ("ruby",)
    assert "backend" in tax.role_families_by_id


def test_visa_negative_checked_before_positive() -> None:
    facts = extract_visa_relocation(
        "We are unable to provide visa sponsorship for this role. Local candidates only."
    )
    assert facts.has_negative is True
    assert facts.has_positive is False

    pos = extract_visa_relocation(
        "We offer full visa sponsorship (EU Blue Card) and a generous relocation package."
    )
    assert pos.has_positive is True
    assert pos.has_negative is False


def test_experience_ignores_company_age_and_nice_to_have() -> None:
    html = """
    <h2>About Us</h2>
    <p>Founded 12 years ago, we have over 10 years of innovation in fintech.</p>
    <h2>Requirements</h2>
    <ul><li>1-2 years of professional Python backend experience.</li></ul>
    <h2>Nice to have</h2>
    <ul><li>5+ years of experience with Kubernetes.</li></ul>
    """
    sections = split_sections(description_html=html, description_text="")
    exp = extract_experience(sections)
    assert exp.min_years == 1
    assert exp.max_years == 2


def test_skills_extractor_handles_go_case_and_java_vs_javascript() -> None:
    sections = split_sections(
        description_html=None,
        description_text="Requirements:\nWe go to production daily using JavaScript and Python.",
    )
    skills = extract_skills(title="Backend Engineer", sections=sections)
    assert "python" in skills.required_languages
    assert "javascript" in skills.required_languages
    assert "go" not in skills.required_languages
    assert "java" not in skills.required_languages


def test_spoken_language_distinguishes_required_vs_plus() -> None:
    req_sections = split_sections(
        description_html=None,
        description_text="Requirements:\nFluent German (C1) and English required.",
    )
    req = extract_spoken_languages(req_sections)
    assert "german" in req.required
    assert "english" in req.required

    plus_sections = split_sections(
        description_html=None,
        description_text="Requirements:\nFluent English required. German is a plus.",
    )
    plus = extract_spoken_languages(plus_sections)
    assert "english" in plus.required
    assert "german" not in plus.required
    assert "german" in plus.preferred


def test_rules_home_country_skips_visa_and_passes() -> None:
    prof = _profile(home_country_code="EG", years_of_experience=1, experience_tolerance_years=1)
    view = _job_view(
        title="Backend Engineer",
        location="Cairo, Egypt",
        work_mode="onsite",
        description_text="Requirements:\n2+ years of Python and PostgreSQL experience.",
    )
    out = evaluate_job(job=view, profile=prof)
    assert out.decision == FilterDecision.RELEVANT


def test_rules_rejects_country_locked_remote_but_passes_global_and_emea() -> None:
    prof = _profile(home_country_code="EG", respect_remote_scope=True)

    us_remote = _job_view(
        title="Backend Engineer",
        location="Remote - US only",
        work_mode="remote",
        description_text="Requirements:\n1+ years Python experience.",
    )
    out_us = evaluate_job(job=us_remote, profile=prof)
    assert out_us.decision == FilterDecision.REJECTED
    assert any(
        r.rule == "location_and_work_mode" and r.outcome == RuleOutcome.REJECT
        for r in out_us.rule_results
    )

    emea_remote = _job_view(
        title="Backend Engineer",
        location="Remote - EMEA",
        work_mode="remote",
        description_text="Requirements:\n1+ years Python experience.",
    )
    assert evaluate_job(job=emea_remote, profile=prof).decision == FilterDecision.RELEVANT

    global_remote = _job_view(
        title="Backend Engineer",
        location="Remote",
        work_mode="remote",
        description_text="Requirements:\n1+ years Python experience.",
    )
    assert evaluate_job(job=global_remote, profile=prof).decision == FilterDecision.RELEVANT


def test_rules_eu_onsite_visa_states() -> None:
    prof = _profile(
        home_country_code="EG",
        relocation_regions=["EU"],
        unknown_visa_policy=UnknownVisaPolicy.NEEDS_REVIEW,
    )

    # Positive relocation -> RELEVANT
    with_reloc = _job_view(
        title="Backend Engineer",
        location="Berlin, Germany",
        work_mode="onsite",
        description_text="Requirements:\n1+ years Python.\nBenefits:\nFull relocation package and visa sponsorship.",
    )
    assert evaluate_job(job=with_reloc, profile=prof).decision == FilterDecision.RELEVANT

    # Negative visa -> REJECTED
    no_visa = _job_view(
        title="Backend Engineer",
        location="Berlin, Germany",
        work_mode="onsite",
        description_text="Requirements:\n1+ years Python. Must already hold a valid EU work permit; no visa sponsorship.",
    )
    assert evaluate_job(job=no_visa, profile=prof).decision == FilterDecision.REJECTED

    # No visa info -> NEEDS_REVIEW
    unknown_visa = _job_view(
        title="Backend Engineer",
        location="Berlin, Germany",
        work_mode="onsite",
        description_text="Requirements:\n1+ years Python and FastAPI.",
    )
    assert evaluate_job(job=unknown_visa, profile=prof).decision == FilterDecision.NEEDS_REVIEW


def test_rules_ashby_hybrid_with_is_remote_flag_and_relocation_passes() -> None:
    """Reproduces adjoe Ashby posting: location='Hamburg', isRemote=True, workplaceType='Hybrid'."""
    prof = _profile(
        home_country_code="EG",
        relocation_regions=["EU"],
        known_skills=["go", "python"],
    )
    parsed = parse_locations([RawLocation(raw="Hamburg", is_remote=True)])
    view = JobView(
        title="Junior Go Backend Developer (f/m/d)",
        title_normalized="junior go backend developer",
        seniority="junior",
        work_mode="hybrid",
        employment_type="full_time",
        department="Ad Network",
        description_text=(
            "Requirements:\nHands-on experience writing Golang.\n"
            "WE WELCOME APPLICATIONS FROM TALENT WORLDWIDE AND PROVIDE RELOCATION SUPPORT TO HAMBURG, GERMANY."
        ),
        locations_parsed=[p.model_dump() for p in parsed],
        location_keys=extract_location_keys(parsed),
        countries=extract_country_codes(parsed),
    )
    out = evaluate_job(job=view, profile=prof)
    assert out.decision == FilterDecision.RELEVANT
    loc_rule = next(r for r in out.rule_results if r.rule == "location_and_work_mode")
    assert loc_rule.outcome == RuleOutcome.PASS
    assert loc_rule.evidence and "RELOCATION SUPPORT" in loc_rule.evidence

    # Even if work_mode were genuinely remote restricted to DE, explicit relocation support still passes
    remote_with_reloc = _job_view(
        title="Backend Engineer",
        location="Remote - Germany",
        work_mode="remote",
        description_text="Requirements:\n1+ years Python.\nWe provide relocation support to Hamburg, Germany.",
    )
    assert evaluate_job(job=remote_with_reloc, profile=prof).decision == FilterDecision.RELEVANT


def test_rules_reject_accountant_ruby_senior_german_and_high_experience() -> None:
    prof = _profile()

    accountant = _job_view(
        title="Senior Accountant",
        location="Cairo, Egypt",
        work_mode="onsite",
        description_text="Manage financial reporting and payroll.",
    )
    assert evaluate_job(job=accountant, profile=prof).decision == FilterDecision.REJECTED

    ruby = _job_view(
        title="Ruby on Rails Backend Engineer",
        location="Remote",
        work_mode="remote",
        description_text="Requirements:\n1+ years Ruby on Rails experience.",
    )
    out_ruby = evaluate_job(job=ruby, profile=prof)
    assert out_ruby.decision == FilterDecision.REJECTED
    assert any(r.rule == "tech_stack" and r.outcome == RuleOutcome.REJECT for r in out_ruby.rule_results)

    senior = _job_view(
        title="Senior Backend Engineer",
        location="Remote",
        work_mode="remote",
        description_text="Requirements:\n1+ years Python.",
    )
    out_sr = evaluate_job(job=senior, profile=prof)
    assert out_sr.decision == FilterDecision.REJECTED
    assert any(r.rule == "seniority" and r.outcome == RuleOutcome.REJECT for r in out_sr.rule_results)

    high_exp = _job_view(
        title="Backend Engineer",
        location="Remote",
        work_mode="remote",
        description_text="Requirements:\nMinimum of 3 years professional Python experience.",
    )
    out_exp = evaluate_job(job=high_exp, profile=prof)
    assert out_exp.decision == FilterDecision.REJECTED
    assert any(r.rule == "experience" and r.outcome == RuleOutcome.REJECT for r in out_exp.rule_results)

    german_req = _job_view(
        title="Backend Engineer",
        location="Berlin, Germany",
        work_mode="hybrid",
        description_text="Requirements:\n1+ years Python. Fluent German (C1) required.\nBenefits:\nVisa sponsorship.",
    )
    out_de = evaluate_job(job=german_req, profile=prof)
    assert out_de.decision == FilterDecision.REJECTED
    assert any(
        r.rule == "spoken_language" and r.outcome == RuleOutcome.REJECT
        for r in out_de.rule_results
    )

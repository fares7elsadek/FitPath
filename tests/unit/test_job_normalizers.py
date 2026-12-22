from decimal import Decimal

import pytest

from app.modules.jobs.domain.services.content_hash import compute_content_hash
from app.modules.jobs.domain.services.normalization.location import (
    country_in_region,
    extract_country_codes,
    extract_location_keys,
    parse_locations,
)
from app.modules.jobs.domain.services.normalization.title import SeniorityLevel, normalize_title
from app.modules.jobs.domain.services.normalization.url import normalize_posting_url
from app.modules.jobs.domain.services.normalization.work_mode import infer_work_mode
from app.modules.sources.domain.entities.posting_dto import RawLocation, WorkMode


@pytest.mark.parametrize(
    ("raw", "expected_norm", "expected_seniority"),
    [
        ("Backend Engineer (m/w/d) - Berlin", "backend engineer", None),
        ("Sr. Back-End SWE (all genders) | Remote", "senior backend software engineer", SeniorityLevel.SENIOR),
        ("Junior Python Dev (f/m/x)", "junior python developer", SeniorityLevel.JUNIOR),
        ("Staff Platform Engineer - Munich", "staff platform engineer", SeniorityLevel.STAFF),
        ("Principal Software Engineer (EMEA)", "principal software engineer", SeniorityLevel.PRINCIPAL),
        ("Head of Engineering", "head of engineering", SeniorityLevel.HEAD_OF),
        ("Working Student Backend (m/w/d)", "working student backend", SeniorityLevel.INTERN),
        ("Mid-Level Full-Stack Engineer", "mid full stack engineer", SeniorityLevel.MID),
        ("C++ Systems Engineer", "c++ systems engineer", None),
        ("C# Backend Engineer", "c# backend engineer", None),
    ],
)
def test_normalize_title(
    raw: str, expected_norm: str, expected_seniority: SeniorityLevel | None
) -> None:
    result = normalize_title(raw)
    assert result.normalized == expected_norm
    assert result.seniority == expected_seniority


def test_normalize_posting_url_strips_tracking_keeps_job_ids() -> None:
    url = "HTTPS://Job-Boards.EU.Greenhouse.IO:443/navvis/jobs/123/?utm_source=linkedin&gh_jid=999&gh_src=abc#apply"
    assert (
        normalize_posting_url(url)
        == "https://job-boards.eu.greenhouse.io/navvis/jobs/123?gh_jid=999"
    )


@pytest.mark.parametrize(
    ("raw_str", "expected_countries", "expected_keys"),
    [
        ("Berlin, Germany", ["DE"], ["city:berlin|DE"]),
        ("München", ["DE"], ["city:munich|DE"]),
        ("Smart Village, Cairo, Egypt", ["EG"], ["city:cairo|EG"]),
        ("Remote - EMEA", [], ["remote:EMEA"]),
        ("Remote - US only", ["US"], ["remote:US"]),
        ("Remote", [], ["remote:GLOBAL"]),
        ("Hybrid (Amsterdam, NL)", ["NL"], ["city:amsterdam|NL"]),
        ("San Francisco, CA", ["US"], ["city:san_francisco|US"]),
        ("Austin, TX", ["US"], ["city:austin|US"]),
        ("Germany; Netherlands", ["DE", "NL"], ["country:DE", "country:NL"]),
    ],
)
def test_parse_locations(
    raw_str: str, expected_countries: list[str], expected_keys: list[str]
) -> None:
    parsed = parse_locations([RawLocation(raw=raw_str, is_remote="remote" in raw_str.lower())])
    assert extract_country_codes(parsed) == expected_countries
    assert extract_location_keys(parsed) == expected_keys


def test_country_in_region() -> None:
    assert country_in_region("DE", "EU") is True
    assert country_in_region("GB", "EU") is False
    assert country_in_region("GB", "UK") is True
    assert country_in_region("GB", "EUROPE") is True
    assert country_in_region("EG", "MENA") is True
    assert country_in_region("EG", "EMEA") is True
    assert country_in_region("EG", "EU") is False
    assert country_in_region("AE", "GCC") is True


def test_infer_work_mode() -> None:
    parsed = parse_locations([RawLocation(raw="Berlin, Germany")])
    mode, src = infer_work_mode(
        provider_work_mode=None,
        parsed_locations=parsed,
        title="Backend Engineer",
        description_text="This is a hybrid position with 2 days a week in the office.",
    )
    assert mode == WorkMode.HYBRID
    assert src == "inferred"

    mode_prov, src_prov = infer_work_mode(
        provider_work_mode=WorkMode.REMOTE,
        parsed_locations=parsed,
        title="Backend Engineer",
        description_text="On-site role.",
    )
    assert mode_prov == WorkMode.REMOTE
    assert src_prov == "provider"


def test_content_hash_stable_across_whitespace_and_key_order() -> None:
    h1 = compute_content_hash(
        title_normalized="backend engineer",
        location_keys=["city:berlin|DE", "city:munich|DE"],
        work_mode="hybrid",
        employment_type="full_time",
        description_text="Build   APIs\n\nin Python.",
        salary_min=Decimal("60000"),
    )
    h2 = compute_content_hash(
        title_normalized="backend engineer",
        location_keys=["city:munich|DE", "city:berlin|DE"],
        work_mode="hybrid",
        employment_type="full_time",
        description_text="build apis in python.",
        salary_min=Decimal("60000"),
    )
    assert h1 == h2

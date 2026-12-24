from datetime import UTC, datetime
from decimal import Decimal
import math

from ats_scrapers.exceptions import CompanyNotFoundError, ScraperError
from ats_scrapers.fetch import MalformedJSONError, RetryExhaustedError
from ats_scrapers.models import ATSType, JobLocation
from ats_scrapers.models import Job as AtsJob
from pydantic import HttpUrl
import pytest

from app.modules.sources.domain.entities.posting_dto import EmploymentType, WorkMode
from app.modules.sources.domain.providers.base import (
    ProviderError,
    ProviderHttpError,
    ProviderPayloadError,
)
from app.modules.sources.infrastructure.providers.ats_scrapers.mapper import (
    bound_external_id,
    map_ats_exception,
    map_ats_job_to_normalized_posting,
    map_ats_job_to_raw_posting,
    map_raw_payload_to_normalized_posting,
)


def test_bound_external_id_preserves_short_and_hashes_long() -> None:
    assert bound_external_id("  job-123  ") == "job-123"
    long_id = "acme.wd5.myworkdayjobs.com/job/" + ("x" * 300)
    bounded = bound_external_id(long_id)
    assert len(bounded) == 64
    assert bounded == bound_external_id(long_id)


def test_map_ats_job_with_html_locations_salary_and_naive_datetime() -> None:
    ats_job = AtsJob(
        url=HttpUrl("https://acme.bamboohr.com/careers/42"),
        apply_url=HttpUrl("https://acme.bamboohr.com/careers/42/apply"),
        title="  Senior Backend Engineer  ",
        company="Acme Corp",
        ats_type=ATSType.BAMBOOHR,
        ats_id="42",
        location="Berlin; Munich",
        locations=[
            JobLocation(label="Berlin", city="Berlin", country_iso="DE", is_primary=True),
            JobLocation(label="Munich, Germany", city="Munich", country_iso="DE"),
        ],
        workplace_type="hybrid",
        employment_type="FULL_TIME",
        department="Engineering",
        requisition_id="REQ-2026-99",
        salary_min=95000.0,
        salary_max=120000.5,
        salary_currency="eur",
        salary_period="YEAR",
        description="<p>Build <strong>distributed</strong> systems.</p><ul><li>Python</li></ul>",
        posted_at=datetime(2026, 12, 1, 10, 30, 0),  # naive datetime
        raw={"custom_field": "value"},
    )

    raw = map_ats_job_to_raw_posting(ats_job)
    assert raw.external_id == "42"
    assert raw.title == "Senior Backend Engineer"

    norm = map_raw_payload_to_normalized_posting(raw)
    assert norm.external_id == "42"
    assert norm.title == "Senior Backend Engineer"
    assert norm.company_name == "Acme Corp"
    assert norm.work_mode == WorkMode.HYBRID
    assert norm.employment_type == EmploymentType.FULL_TIME
    assert norm.department == "Engineering"
    assert norm.requisition_id == "REQ-2026-99"
    assert norm.posting_url == "https://acme.bamboohr.com/careers/42"
    assert norm.apply_url == "https://acme.bamboohr.com/careers/42/apply"
    assert norm.published_at == datetime(2026, 12, 1, 10, 30, 0, tzinfo=UTC)
    assert norm.description_html is not None and "<p>" in norm.description_html
    assert "Build distributed systems." in norm.description_text
    assert "- Python" in norm.description_text
    assert norm.salary is not None
    assert norm.salary.min_amount == Decimal("95000.0")
    assert norm.salary.max_amount == Decimal("120000.5")
    assert norm.salary.currency == "EUR"
    assert norm.salary.interval == "yearly"
    assert [loc.raw for loc in norm.locations] == ["Berlin, DE", "Munich, Germany"]


def test_map_ats_job_plain_text_commitment_fallback_and_remote_fallback() -> None:
    ats_job = AtsJob(
        url=HttpUrl("https://acme.pinpointhq.com/en/postings/abc"),
        title="Working Student Backend",
        company="Acme",
        ats_type=ATSType.PINPOINT,
        ats_id="abc",
        is_remote=True,
        commitment="Werkstudent 20h/week",
        team="Platform Team",
        description="Plain text description &amp; details.\nSecond line.",
        salary_min=math.inf,
        salary_max=math.nan,
        salary_currency="USD",
        salary_period="HOUR",
    )

    norm = map_ats_job_to_normalized_posting(ats_job)
    assert norm.work_mode == WorkMode.REMOTE
    assert norm.employment_type == EmploymentType.INTERNSHIP
    assert norm.department == "Platform Team"
    assert norm.description_html is None
    assert "Plain text description & details." in norm.description_text
    assert norm.salary is None  # non-finite floats rejected safely
    assert len(norm.locations) == 1
    assert norm.locations[0].raw == "Remote"
    assert norm.locations[0].is_remote is True


def test_map_ats_job_truncates_oversized_fields() -> None:
    long_id = "x" * 400
    ats_job = AtsJob(
        url=HttpUrl("https://acme.wd5.myworkdayjobs.com/External/job/role"),
        title="T" * 600,
        company="C" * 300,
        ats_type=ATSType.WORKDAY,
        ats_id=long_id,
        department="D" * 400,
        requisition_id="R" * 400,
        workplace_type="onsite_or_remote",
    )

    norm = map_ats_job_to_normalized_posting(ats_job)
    assert len(norm.external_id) == 64
    assert len(norm.title) == 500
    assert norm.company_name is not None and len(norm.company_name) == 200
    assert norm.department is not None and len(norm.department) == 255
    assert norm.requisition_id is not None and len(norm.requisition_id) == 255
    assert norm.work_mode is None  # onsite_or_remote deferred to FitPath inference


@pytest.mark.parametrize(
    ("exc", "expected_cls", "expected_status"),
    [
        (CompanyNotFoundError("not found"), ProviderHttpError, 404),
        (MalformedJSONError("bad json"), ProviderPayloadError, None),
        (RetryExhaustedError("503 after 3"), ProviderHttpError, 503),
        (TimeoutError(), ProviderError, None),
        (ScraperError("generic"), ProviderError, None),
        (RuntimeError("boom"), ProviderError, None),
    ],
)
def test_map_ats_exception(
    exc: Exception,
    expected_cls: type[ProviderError],
    expected_status: int | None,
) -> None:
    mapped = map_ats_exception(exc, label="Workday (acme)")
    assert isinstance(mapped, expected_cls)
    if expected_status is not None:
        assert isinstance(mapped, ProviderHttpError)
        assert mapped.status_code == expected_status

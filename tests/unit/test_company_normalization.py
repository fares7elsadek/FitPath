import pytest

from app.modules.companies.domain.entities.company_entity import (
    normalize_company_name,
    normalize_domain,
)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Stripe, Inc.", "stripe"),
        ("Meta Platforms, Inc.", "meta platforms"),
        ("OpenAI LLC", "openai"),
        ("Acme Co., Ltd.", "acme"),
        ("SAP SE", "sap"),
        ("  Datadog   Corporation  ", "datadog"),
        ("Inc", "inc"),  # single token not stripped to empty
    ],
)
def test_normalize_company_name(raw: str, expected: str) -> None:
    assert normalize_company_name(raw) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("https://www.Stripe.com/careers", "stripe.com"),
        ("http://WWW.Example.org", "example.org"),
        ("linear.app", "linear.app"),
        ("   ", None),
        (None, None),
    ],
)
def test_normalize_domain(raw: str | None, expected: str | None) -> None:
    assert normalize_domain(raw) == expected

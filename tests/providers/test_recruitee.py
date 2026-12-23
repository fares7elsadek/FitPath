from datetime import UTC, datetime
from decimal import Decimal
import json
from pathlib import Path

import httpx
import pytest
import respx

from app.modules.sources.domain.entities.posting_dto import EmploymentType, WorkMode
from app.modules.sources.domain.providers.base import (
    ProviderContext,
    ProviderHttpError,
    ProviderPayloadError,
)
from app.modules.sources.infrastructure.providers.recruitee import (
    RecruiteeConfig,
    RecruiteeProvider,
)
from app.shared.infrastructure.http_client import OutboundHttpClient

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "providers"


@respx.mock
async def test_recruitee_lists_and_normalizes_fixture() -> None:
    payload = json.loads((FIXTURES / "recruitee_offers.json").read_text(encoding="utf-8"))
    respx.get("https://nordictech.recruitee.com/api/offers/").mock(
        return_value=httpx.Response(200, json=payload)
    )

    provider = RecruiteeProvider()
    cfg = RecruiteeConfig(subdomain="nordictech")
    assert provider.build_provider_key(cfg) == "nordictech"

    client = OutboundHttpClient(max_retries=0)
    ctx = ProviderContext(http_client=client)
    try:
        raws = [raw async for raw in provider.list_postings(cfg, ctx)]
    finally:
        await client.aclose()

    # Draft and talent_pool entries are skipped
    assert len(raws) == 2

    first = provider.normalize(raws[0])
    assert first.external_id == "2833977"
    assert first.title == "Backend Python Engineer"
    assert first.company_name == "NordicTech BV"
    assert first.department == "Platform Engineering"
    assert first.work_mode == WorkMode.HYBRID
    assert first.employment_type == EmploymentType.FULL_TIME
    assert [loc.raw for loc in first.locations] == ["Amsterdam, Netherlands", "Berlin, Germany"]
    assert first.salary is not None
    assert first.salary.min_amount == Decimal("65000")
    assert first.salary.max_amount == Decimal("85000")
    assert first.salary.currency == "EUR"
    assert first.salary.interval == "year"
    assert first.published_at == datetime(2026, 9, 1, 9, 0, tzinfo=UTC)
    assert first.posting_url == "https://nordictech.recruitee.com/o/backend-python-engineer"
    assert first.apply_url == "https://nordictech.recruitee.com/o/backend-python-engineer/c/new"
    assert "Build event-driven services" in first.description_text
    assert "3+ years Python" in first.description_text

    second = provider.normalize(raws[1])
    assert second.external_id == "2833978"
    assert second.work_mode == WorkMode.REMOTE
    assert second.employment_type == EmploymentType.CONTRACT
    assert second.locations[0].raw == "Remote, EU"
    assert second.locations[0].is_remote is True
    assert second.apply_url == "https://nordictech.recruitee.com/o/remote-data-analyst/c/new"
    assert second.salary is None


@respx.mock
async def test_recruitee_empty_feed_filters_and_missing_optional_fields() -> None:
    route = respx.get("https://filtered.recruitee.com/api/offers/").mock(
        return_value=httpx.Response(200, json={"offers": []})
    )
    respx.get("https://minimal.recruitee.com/api/offers/").mock(
        return_value=httpx.Response(
            200,
            json={"offers": [{"id": 10, "title": "Support Specialist", "on_site": True}]},
        )
    )

    provider = RecruiteeProvider()
    cfg = RecruiteeConfig(subdomain="filtered", department="Engineering", tag="backend")
    assert provider.build_provider_key(cfg) == "filtered:dept=engineering:tag=backend"

    client = OutboundHttpClient(max_retries=0)
    try:
        empty = [
            raw async for raw in provider.list_postings(cfg, ProviderContext(http_client=client))
        ]
        assert empty == []
        assert route.calls[0].request.url.params["department"] == "Engineering"
        assert route.calls[0].request.url.params["tag"] == "backend"

        minimal = [
            raw
            async for raw in provider.list_postings(
                RecruiteeConfig(subdomain="minimal"),
                ProviderContext(http_client=client),
            )
        ]
        assert len(minimal) == 1
        norm = provider.normalize(minimal[0])
        assert norm.external_id == "10"
        assert norm.work_mode == WorkMode.ONSITE
        assert norm.locations == []
        assert norm.employment_type is None
        assert norm.published_at is None
        assert norm.salary is None
        assert norm.posting_url == "https://minimal.recruitee.com/o/10"
    finally:
        await client.aclose()


@respx.mock
async def test_recruitee_errors_rate_limit_timeout_and_invalid_payload() -> None:
    route = respx.get("https://retry.recruitee.com/api/offers/").mock(
        side_effect=[
            httpx.Response(429, headers={"Retry-After": "0"}),
            httpx.Response(200, json={"offers": []}),
        ]
    )
    provider = RecruiteeProvider()
    client = OutboundHttpClient(max_retries=2, base_backoff_seconds=0.01)
    try:
        raws = [
            raw
            async for raw in provider.list_postings(
                RecruiteeConfig(subdomain="retry"),
                ProviderContext(http_client=client),
            )
        ]
        assert raws == []
        assert route.call_count == 2
    finally:
        await client.aclose()

    respx.get("https://down.recruitee.com/api/offers/").mock(
        return_value=httpx.Response(503, text="Service Unavailable")
    )
    respx.get("https://slow.recruitee.com/api/offers/").mock(
        side_effect=httpx.ConnectTimeout("timeout")
    )
    respx.get("https://bad.recruitee.com/api/offers/").mock(
        return_value=httpx.Response(200, json={"not_offers": []})
    )
    client2 = OutboundHttpClient(max_retries=0)
    try:
        with pytest.raises(ProviderHttpError) as exc_info:
            _ = [
                raw
                async for raw in provider.list_postings(
                    RecruiteeConfig(subdomain="down"),
                    ProviderContext(http_client=client2),
                )
            ]
        assert exc_info.value.status_code == 503

        with pytest.raises(httpx.ConnectTimeout):
            _ = [
                raw
                async for raw in provider.list_postings(
                    RecruiteeConfig(subdomain="slow"),
                    ProviderContext(http_client=client2),
                )
            ]

        with pytest.raises(ProviderPayloadError):
            _ = [
                raw
                async for raw in provider.list_postings(
                    RecruiteeConfig(subdomain="bad"),
                    ProviderContext(http_client=client2),
                )
            ]
    finally:
        await client2.aclose()

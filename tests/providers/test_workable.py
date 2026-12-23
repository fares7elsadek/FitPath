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
from app.modules.sources.infrastructure.providers.workable import (
    WorkableConfig,
    WorkableProvider,
)
from app.shared.infrastructure.http_client import OutboundHttpClient

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "providers"


@respx.mock
async def test_workable_lists_and_normalizes_fixture() -> None:
    payload = json.loads((FIXTURES / "workable_jobs.json").read_text(encoding="utf-8"))
    route = respx.get("https://apply.workable.com/api/v1/widget/accounts/acme-cloud").mock(
        return_value=httpx.Response(200, json=payload)
    )

    provider = WorkableProvider()
    cfg = WorkableConfig(account_slug="Acme-Cloud")
    assert provider.build_provider_key(cfg) == "acme-cloud"

    client = OutboundHttpClient(max_retries=0)
    ctx = ProviderContext(http_client=client)
    try:
        raws = [
            raw
            async for raw in provider.list_postings(WorkableConfig(account_slug="acme-cloud"), ctx)
        ]
    finally:
        await client.aclose()

    assert route.call_count == 1
    assert route.calls[0].request.url.params["details"] == "true"
    assert ctx.http_requests == 1
    assert len(raws) == 2

    first = provider.normalize(raws[0])
    assert first.external_id == "A1B2C3D4E5"
    assert first.title == "Senior Backend Engineer"
    assert first.company_name == "Acme Cloud Ltd"
    assert first.employment_type == EmploymentType.FULL_TIME
    assert first.work_mode == WorkMode.REMOTE
    assert first.requisition_id == "ENG-2026-07"
    assert first.department == "Engineering"
    assert len(first.locations) == 1
    assert first.locations[0].raw == "Berlin, Germany"
    assert first.locations[0].is_remote is True
    assert first.salary is not None
    assert first.salary.min_amount == Decimal("85000")
    assert first.salary.max_amount == Decimal("105000")
    assert first.salary.currency == "EUR"
    assert first.published_at == datetime(2026, 10, 15, 0, 0, tzinfo=UTC)
    assert first.posting_url == "https://apply.workable.com/acme-cloud/j/A1B2C3D4E5/"
    assert first.apply_url == "https://apply.workable.com/acme-cloud/j/A1B2C3D4E5/apply/"
    assert "Build distributed Python & PostgreSQL systems." in first.description_text
    assert "<p>" not in first.description_text

    second = provider.normalize(raws[1])
    assert second.external_id == "F9E8D7C6B5"
    assert second.department == "Design"
    assert second.employment_type == EmploymentType.PART_TIME
    assert second.work_mode == WorkMode.HYBRID
    assert second.locations[0].raw == "London, United Kingdom"
    assert second.salary is None
    assert second.apply_url == "https://apply.workable.com/acme-cloud/j/F9E8D7C6B5/apply/"


@respx.mock
async def test_workable_empty_feed_and_missing_optional_fields() -> None:
    respx.get("https://apply.workable.com/api/v1/widget/accounts/emptyco").mock(
        return_value=httpx.Response(200, json={"name": "Empty Co", "jobs": []})
    )
    respx.get("https://apply.workable.com/api/v1/widget/accounts/minimal").mock(
        return_value=httpx.Response(
            200,
            json={
                "jobs": [
                    {
                        "id": 42,
                        "title": "Generalist",
                    }
                ]
            },
        )
    )

    provider = WorkableProvider()
    client = OutboundHttpClient(max_retries=0)
    try:
        empty = [
            raw
            async for raw in provider.list_postings(
                WorkableConfig(account_slug="emptyco"),
                ProviderContext(http_client=client),
            )
        ]
        assert empty == []

        minimal = [
            raw
            async for raw in provider.list_postings(
                WorkableConfig(account_slug="minimal"),
                ProviderContext(http_client=client),
            )
        ]
        assert len(minimal) == 1
        norm = provider.normalize(minimal[0])
        assert norm.external_id == "42"
        assert norm.locations == []
        assert norm.salary is None
        assert norm.published_at is None
        assert norm.employment_type is None
        assert norm.work_mode is None
        assert norm.department is None
        assert norm.posting_url == "https://apply.workable.com/minimal/j/42/"
        assert norm.apply_url == "https://apply.workable.com/minimal/j/42/"
    finally:
        await client.aclose()


@respx.mock
async def test_workable_deduplicates_duplicate_shortcodes_in_response() -> None:
    respx.get("https://apply.workable.com/api/v1/widget/accounts/dupco").mock(
        return_value=httpx.Response(
            200,
            json={
                "jobs": [
                    {"shortcode": "SAME1", "title": "Engineer"},
                    {"shortcode": "SAME1", "title": "Engineer Duplicate"},
                ]
            },
        )
    )
    provider = WorkableProvider()
    client = OutboundHttpClient(max_retries=0)
    try:
        raws = [
            raw
            async for raw in provider.list_postings(
                WorkableConfig(account_slug="dupco"),
                ProviderContext(http_client=client),
            )
        ]
        assert len(raws) == 1
        assert raws[0].external_id == "SAME1"
    finally:
        await client.aclose()


@respx.mock
async def test_workable_retries_429_and_handles_http_errors_and_timeouts() -> None:
    route = respx.get("https://apply.workable.com/api/v1/widget/accounts/ratelimited").mock(
        side_effect=[
            httpx.Response(429, headers={"Retry-After": "0"}),
            httpx.Response(200, json={"jobs": []}),
        ]
    )
    provider = WorkableProvider()
    client = OutboundHttpClient(max_retries=2, base_backoff_seconds=0.01)
    try:
        raws = [
            raw
            async for raw in provider.list_postings(
                WorkableConfig(account_slug="ratelimited"),
                ProviderContext(http_client=client),
            )
        ]
        assert raws == []
        assert route.call_count == 2
    finally:
        await client.aclose()

    respx.get("https://apply.workable.com/api/v1/widget/accounts/notfound").mock(
        return_value=httpx.Response(404, text="Not Found")
    )
    respx.get("https://apply.workable.com/api/v1/widget/accounts/slow").mock(
        side_effect=httpx.ReadTimeout("timed out")
    )
    client2 = OutboundHttpClient(max_retries=0)
    try:
        with pytest.raises(ProviderHttpError) as exc_info:
            _ = [
                raw
                async for raw in provider.list_postings(
                    WorkableConfig(account_slug="notfound"),
                    ProviderContext(http_client=client2),
                )
            ]
        assert exc_info.value.status_code == 404

        with pytest.raises(httpx.ReadTimeout):
            _ = [
                raw
                async for raw in provider.list_postings(
                    WorkableConfig(account_slug="slow"),
                    ProviderContext(http_client=client2),
                )
            ]
    finally:
        await client2.aclose()


@respx.mock
async def test_workable_invalid_payloads_raise_provider_payload_error() -> None:
    respx.get("https://apply.workable.com/api/v1/widget/accounts/badjson").mock(
        return_value=httpx.Response(200, text="not-json")
    )
    respx.get("https://apply.workable.com/api/v1/widget/accounts/missingid").mock(
        return_value=httpx.Response(200, json={"jobs": [{"title": "No ID"}]})
    )
    provider = WorkableProvider()
    client = OutboundHttpClient(max_retries=0)
    try:
        for slug in ("badjson", "missingid"):
            with pytest.raises(ProviderPayloadError):
                _ = [
                    raw
                    async for raw in provider.list_postings(
                        WorkableConfig(account_slug=slug),
                        ProviderContext(http_client=client),
                    )
                ]
    finally:
        await client.aclose()

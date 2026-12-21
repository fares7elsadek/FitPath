from decimal import Decimal
import json
from pathlib import Path

import httpx
import pytest
import respx

from app.modules.sources.domain.entities.posting_dto import EmploymentType, WorkMode
from app.modules.sources.domain.providers.base import (
    ProviderContext,
    ProviderPayloadError,
)
from app.modules.sources.infrastructure.providers.lever import (
    LeverConfig,
    LeverProvider,
)
from app.shared.infrastructure.http_client import OutboundHttpClient

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "providers"


@respx.mock
async def test_lever_lists_and_normalizes_fixture() -> None:
    payload = json.loads((FIXTURES / "lever_postings.json").read_text(encoding="utf-8"))
    respx.get("https://api.lever.co/v0/postings/acme").mock(
        return_value=httpx.Response(200, json=payload)
    )

    provider = LeverProvider()
    cfg = LeverConfig(site="acme", region="us")
    assert provider.build_provider_key(cfg) == "acme"

    client = OutboundHttpClient(max_retries=0)
    ctx = ProviderContext(http_client=client)
    try:
        raws = [raw async for raw in provider.list_postings(cfg, ctx)]
    finally:
        await client.aclose()

    assert len(raws) == 1
    norm = provider.normalize(raws[0])
    assert norm.title == "Backend Software Engineer"
    assert norm.work_mode == WorkMode.REMOTE
    assert norm.employment_type == EmploymentType.FULL_TIME
    assert len(norm.locations) == 2
    assert norm.salary is not None
    assert norm.salary.min_amount == Decimal("90000")
    assert norm.salary.currency == "GBP"
    assert "5+ years Python" in norm.description_text
    assert norm.published_at is not None


@respx.mock
async def test_lever_eu_region_and_pagination() -> None:
    provider = LeverProvider()
    provider.PAGE_LIMIT = 2  # trigger multi-page loop cleanly

    cfg = LeverConfig(site="eurocorp", region="eu")
    assert provider.build_provider_key(cfg) == "eu:eurocorp"

    page1 = [
        {"id": "1", "text": "Role 1", "hostedUrl": "https://jobs.eu.lever.co/eurocorp/1"},
        {"id": "2", "text": "Role 2", "hostedUrl": "https://jobs.eu.lever.co/eurocorp/2"},
    ]
    page2 = [
        {"id": "3", "text": "Role 3", "hostedUrl": "https://jobs.eu.lever.co/eurocorp/3"},
    ]
    route = respx.get("https://api.eu.lever.co/v0/postings/eurocorp").mock(
        side_effect=[
            httpx.Response(200, json=page1),
            httpx.Response(200, json=page2),
        ]
    )

    client = OutboundHttpClient(max_retries=0)
    ctx = ProviderContext(http_client=client)
    try:
        raws = [raw async for raw in provider.list_postings(cfg, ctx)]
    finally:
        await client.aclose()

    assert route.call_count == 2
    assert [r.external_id for r in raws] == ["1", "2", "3"]


@respx.mock
async def test_lever_non_list_payload_raises_error() -> None:
    respx.get("https://api.lever.co/v0/postings/bad").mock(
        return_value=httpx.Response(200, json={"error": "not a list"})
    )
    provider = LeverProvider()
    client = OutboundHttpClient(max_retries=0)
    try:
        with pytest.raises(ProviderPayloadError):
            _ = [
                raw
                async for raw in provider.list_postings(
                    LeverConfig(site="bad"),
                    ProviderContext(http_client=client),
                )
            ]
    finally:
        await client.aclose()

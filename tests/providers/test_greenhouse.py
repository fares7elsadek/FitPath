import json
from pathlib import Path

import httpx
import pytest
import respx

from app.modules.sources.domain.entities.posting_dto import WorkMode
from app.modules.sources.domain.providers.base import (
    ProviderContext,
    ProviderHttpError,
    ProviderPayloadError,
)
from app.modules.sources.infrastructure.providers.greenhouse import (
    GreenhouseConfig,
    GreenhouseProvider,
)
from app.shared.infrastructure.http_client import OutboundHttpClient

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "providers"


@respx.mock
async def test_greenhouse_lists_and_normalizes_fixture() -> None:
    payload = json.loads((FIXTURES / "greenhouse_jobs.json").read_text(encoding="utf-8"))
    respx.get("https://boards-api.greenhouse.io/v1/boards/acme/jobs").mock(
        return_value=httpx.Response(200, json=payload)
    )

    provider = GreenhouseProvider()
    cfg = GreenhouseConfig(board_token="acme")
    client = OutboundHttpClient(max_retries=0)
    ctx = ProviderContext(http_client=client)

    try:
        raws = [raw async for raw in provider.list_postings(cfg, ctx)]
    finally:
        await client.aclose()

    assert ctx.http_requests == 1
    assert len(raws) == 2

    first = provider.normalize(raws[0])
    assert first.external_id == "4012345"
    assert first.title == "Senior Backend Engineer"
    assert first.work_mode == WorkMode.REMOTE
    assert first.requisition_id == "REQ-2026-01"
    assert first.department == "Engineering"
    assert "Build scalable Python & PostgreSQL services." in first.description_text
    assert "<p>" not in first.description_text

    second = provider.normalize(raws[1])
    assert second.work_mode == WorkMode.HYBRID


@respx.mock
async def test_greenhouse_retries_on_429_and_raises_on_500() -> None:
    route = respx.get("https://boards-api.greenhouse.io/v1/boards/acme/jobs").mock(
        side_effect=[
            httpx.Response(429, headers={"Retry-After": "0"}),
            httpx.Response(200, json={"jobs": []}),
        ]
    )
    provider = GreenhouseProvider()
    client = OutboundHttpClient(max_retries=2, base_backoff_seconds=0.01)
    ctx = ProviderContext(http_client=client)
    try:
        raws = [
            raw async for raw in provider.list_postings(GreenhouseConfig(board_token="acme"), ctx)
        ]
        assert raws == []
        assert route.call_count == 2
    finally:
        await client.aclose()

    respx.get("https://boards-api.greenhouse.io/v1/boards/broken/jobs").mock(
        return_value=httpx.Response(500, text="Server Error")
    )
    client2 = OutboundHttpClient(max_retries=1, base_backoff_seconds=0.01)
    try:
        with pytest.raises(ProviderHttpError) as exc_info:
            _ = [
                raw
                async for raw in provider.list_postings(
                    GreenhouseConfig(board_token="broken"),
                    ProviderContext(http_client=client2),
                )
            ]
        assert exc_info.value.status_code == 500
    finally:
        await client2.aclose()


@respx.mock
async def test_greenhouse_malformed_payload_raises_provider_payload_error() -> None:
    respx.get("https://boards-api.greenhouse.io/v1/boards/bad/jobs").mock(
        return_value=httpx.Response(200, json={"unexpected": "shape"})
    )
    provider = GreenhouseProvider()
    client = OutboundHttpClient(max_retries=0)
    try:
        with pytest.raises(ProviderPayloadError):
            _ = [
                raw
                async for raw in provider.list_postings(
                    GreenhouseConfig(board_token="bad"),
                    ProviderContext(http_client=client),
                )
            ]
    finally:
        await client.aclose()

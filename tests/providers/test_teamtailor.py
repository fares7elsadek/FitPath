from datetime import UTC, datetime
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
from app.modules.sources.infrastructure.providers.teamtailor import (
    TeamtailorConfig,
    TeamtailorProvider,
)
from app.shared.domain.exceptions import ValidationException
from app.shared.infrastructure.http_client import OutboundHttpClient

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "providers"


@respx.mock
async def test_teamtailor_lists_and_normalizes_rss_fixture() -> None:
    xml_body = (FIXTURES / "teamtailor_jobs.rss").read_text(encoding="utf-8")
    respx.get("https://fjord.teamtailor.com/jobs.rss").mock(
        return_value=httpx.Response(
            200, text=xml_body, headers={"Content-Type": "application/rss+xml"}
        )
    )

    provider = TeamtailorProvider()
    cfg = TeamtailorConfig(company_slug="fjord")
    assert provider.build_provider_key(cfg) == "fjord"
    assert (
        provider.build_provider_key(
            TeamtailorConfig(feed_url="https://fjord.teamtailor.com/jobs.rss")
        )
        == "fjord"
    )

    client = OutboundHttpClient(max_retries=0)
    ctx = ProviderContext(http_client=client)
    try:
        raws = [raw async for raw in provider.list_postings(cfg, ctx)]
    finally:
        await client.aclose()

    # Third incomplete item (no title/link) is gracefully skipped
    assert len(raws) == 2

    first = provider.normalize(raws[0])
    assert first.external_id == "123456-senior-backend-engineer"
    assert first.title == "Senior Backend Engineer"
    assert first.company_name == "Fjord Systems"
    assert first.work_mode == WorkMode.HYBRID
    assert first.department == "Engineering"
    assert [loc.raw for loc in first.locations] == ["Stockholm, Sweden", "London, United Kingdom"]
    assert first.published_at == datetime(2026, 12, 15, 8, 30, tzinfo=UTC)
    assert first.posting_url == "https://fjord.teamtailor.com/jobs/123456-senior-backend-engineer"
    assert first.apply_url == first.posting_url
    assert "Build resilient APIs" in first.description_text

    second = provider.normalize(raws[1])
    assert second.external_id == "https://fjord.teamtailor.com/jobs/789012-platform-sre"
    assert second.work_mode == WorkMode.REMOTE
    assert len(second.locations) == 1
    assert second.locations[0].raw == "Remote"
    assert second.locations[0].is_remote is True
    assert second.published_at is None
    assert second.department is None
    assert second.salary is None


@respx.mock
async def test_teamtailor_custom_feed_url_pagination_and_duplicate_guard() -> None:
    provider = TeamtailorProvider()
    provider.PAGE_LIMIT = 2

    cfg = TeamtailorConfig(feed_url="https://careers.customco.example/jobs.rss")
    assert provider.build_provider_key(cfg) == "careers.customco.example/jobs.rss"

    page1 = """<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>CustomCo</title>
      <item><title>Role 1</title><link>https://careers.customco.example/jobs/1</link><guid>1</guid></item>
      <item><title>Role 2</title><link>https://careers.customco.example/jobs/2</link><guid>2</guid></item>
    </channel></rss>"""
    page2 = """<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel><title>CustomCo</title>
      <item><title>Role 2</title><link>https://careers.customco.example/jobs/2</link><guid>2</guid></item>
      <item><title>Role 3</title><link>https://careers.customco.example/jobs/3</link><guid>3</guid></item>
    </channel></rss>"""
    # Page 3 returns only already-seen items -> loop must terminate without infinite loop
    page3 = page2

    route = respx.get("https://careers.customco.example/jobs.rss").mock(
        side_effect=[
            httpx.Response(200, text=page1),
            httpx.Response(200, text=page2),
            httpx.Response(200, text=page3),
        ]
    )

    client = OutboundHttpClient(max_retries=0, resolver=lambda _: ["93.184.216.34"])
    ctx = ProviderContext(http_client=client)
    try:
        raws = [raw async for raw in provider.list_postings(cfg, ctx)]
    finally:
        await client.aclose()

    assert route.call_count == 3
    assert [r.external_id for r in raws] == ["1", "2", "3"]


@respx.mock
async def test_teamtailor_empty_feed_ssrf_and_error_handling() -> None:
    respx.get("https://empty.teamtailor.com/jobs.rss").mock(
        return_value=httpx.Response(
            200,
            text='<?xml version="1.0"?><rss version="2.0"><channel><title>Empty</title></channel></rss>',
        )
    )
    respx.get("https://badxml.teamtailor.com/jobs.rss").mock(
        return_value=httpx.Response(200, text="<rss><channel><unclosed>")
    )
    respx.get("https://htmlresp.teamtailor.com/jobs.rss").mock(
        return_value=httpx.Response(200, text="<!DOCTYPE html><html><body>Not a feed</body></html>")
    )
    respx.get("https://down.teamtailor.com/jobs.rss").mock(
        return_value=httpx.Response(502, text="Bad Gateway")
    )
    respx.get("https://timeout.teamtailor.com/jobs.rss").mock(
        side_effect=httpx.ReadTimeout("timeout")
    )
    route_429 = respx.get("https://limited.teamtailor.com/jobs.rss").mock(
        side_effect=[
            httpx.Response(429, headers={"Retry-After": "0"}),
            httpx.Response(
                200,
                text='<?xml version="1.0"?><rss version="2.0"><channel><title>OK</title></channel></rss>',
            ),
        ]
    )

    provider = TeamtailorProvider()
    client = OutboundHttpClient(max_retries=0)
    try:
        empty = [
            raw
            async for raw in provider.list_postings(
                TeamtailorConfig(company_slug="empty"),
                ProviderContext(http_client=client),
            )
        ]
        assert empty == []

        for slug in ("badxml", "htmlresp"):
            with pytest.raises(ProviderPayloadError):
                _ = [
                    raw
                    async for raw in provider.list_postings(
                        TeamtailorConfig(company_slug=slug),
                        ProviderContext(http_client=client),
                    )
                ]

        with pytest.raises(ProviderHttpError) as exc_info:
            _ = [
                raw
                async for raw in provider.list_postings(
                    TeamtailorConfig(company_slug="down"),
                    ProviderContext(http_client=client),
                )
            ]
        assert exc_info.value.status_code == 502

        with pytest.raises(httpx.ReadTimeout):
            _ = [
                raw
                async for raw in provider.list_postings(
                    TeamtailorConfig(company_slug="timeout"),
                    ProviderContext(http_client=client),
                )
            ]

        # SSRF guard blocks private custom feed_url
        with pytest.raises(ValidationException):
            _ = [
                raw
                async for raw in provider.list_postings(
                    TeamtailorConfig(feed_url="http://127.0.0.1/jobs.rss"),
                    ProviderContext(http_client=client),
                )
            ]
    finally:
        await client.aclose()

    retry_client = OutboundHttpClient(max_retries=2, base_backoff_seconds=0.01)
    try:
        raws = [
            raw
            async for raw in provider.list_postings(
                TeamtailorConfig(company_slug="limited"),
                ProviderContext(http_client=retry_client),
            )
        ]
        assert raws == []
        assert route_429.call_count == 2
    finally:
        await retry_client.aclose()

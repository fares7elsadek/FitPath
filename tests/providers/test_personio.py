from datetime import UTC, datetime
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
from app.modules.sources.infrastructure.providers.personio import (
    PersonioConfig,
    PersonioProvider,
)
from app.shared.infrastructure.http_client import OutboundHttpClient

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "providers"


@respx.mock
async def test_personio_lists_and_normalizes_xml_fixture_with_language() -> None:
    xml_body = (FIXTURES / "personio_jobs.xml").read_text(encoding="utf-8")
    route = respx.get("https://alpentech.jobs.personio.de/xml").mock(
        return_value=httpx.Response(200, text=xml_body, headers={"Content-Type": "application/xml"})
    )

    provider = PersonioProvider()
    cfg = PersonioConfig(company_slug="alpentech", domain="de", language="en")
    assert provider.build_provider_key(cfg) == "alpentech:en"
    assert (
        provider.build_provider_key(PersonioConfig(company_slug="AlpenTech", domain="com"))
        == "com:alpentech"
    )

    client = OutboundHttpClient(max_retries=0)
    ctx = ProviderContext(http_client=client)
    try:
        raws = [raw async for raw in provider.list_postings(cfg, ctx)]
    finally:
        await client.aclose()

    assert route.call_count == 1
    assert route.calls[0].request.url.params["language"] == "en"
    assert len(raws) == 3

    first = provider.normalize(raws[0])
    assert first.external_id == "2800938"
    assert first.title == "Senior Backend Engineer (m/f/d)"
    assert first.company_name == "AlpenTech GmbH"
    assert first.department == "Engineering"
    assert first.employment_type == EmploymentType.FULL_TIME
    assert [loc.raw for loc in first.locations] == ["Berlin", "Munich", "Remote"]
    assert first.locations[2].is_remote is True
    assert first.published_at == datetime(2026, 9, 14, 6, 30, tzinfo=UTC)
    assert first.posting_url == "https://alpentech.jobs.personio.de/job/2800938?language=en"
    assert first.apply_url == "https://alpentech.jobs.personio.de/job/2800938?language=en#apply"
    assert "Build reliable microservices with Python & FastAPI." in first.description_text
    assert "5+ years backend engineering" in first.description_text
    assert first.salary is None

    second = provider.normalize(raws[1])
    assert second.employment_type == EmploymentType.INTERNSHIP
    assert second.work_mode == WorkMode.REMOTE
    assert second.department == "Design"
    assert second.published_at is None

    third = provider.normalize(raws[2])
    assert third.employment_type == EmploymentType.PART_TIME


@respx.mock
async def test_personio_com_domain_empty_feed_and_deduplication() -> None:
    respx.get("https://empty.jobs.personio.com/xml").mock(
        return_value=httpx.Response(
            200,
            text='<?xml version="1.0"?><workzag-jobs></workzag-jobs>',
            headers={"Content-Type": "application/xml"},
        )
    )
    respx.get("https://dups.jobs.personio.de/xml").mock(
        return_value=httpx.Response(
            200,
            text="""<?xml version="1.0"?>
            <workzag-jobs>
              <position><id>1</id><name>Engineer</name></position>
              <position><id>1</id><name>Engineer Duplicate</name></position>
              <position><name>Missing ID</name></position>
            </workzag-jobs>""",
            headers={"Content-Type": "application/xml"},
        )
    )

    provider = PersonioProvider()
    client = OutboundHttpClient(max_retries=0)
    try:
        empty = [
            raw
            async for raw in provider.list_postings(
                PersonioConfig(company_slug="empty", domain="com"),
                ProviderContext(http_client=client),
            )
        ]
        assert empty == []

        dups = [
            raw
            async for raw in provider.list_postings(
                PersonioConfig(company_slug="dups"),
                ProviderContext(http_client=client),
            )
        ]
        assert [r.external_id for r in dups] == ["1"]
        norm = provider.normalize(dups[0])
        assert norm.posting_url == "https://dups.jobs.personio.de/job/1"
        assert norm.apply_url == "https://dups.jobs.personio.de/job/1#apply"
    finally:
        await client.aclose()


@respx.mock
async def test_personio_unavailable_feed_html_errors_rate_limit_and_timeout() -> None:
    respx.get("https://disabled.jobs.personio.de/xml").mock(
        return_value=httpx.Response(404, text="Not Found")
    )
    respx.get("https://htmlpage.jobs.personio.de/xml").mock(
        return_value=httpx.Response(
            200,
            text="<!DOCTYPE html><html><body>Careers page</body></html>",
            headers={"Content-Type": "text/html; charset=utf-8"},
        )
    )
    respx.get("https://wrongroot.jobs.personio.de/xml").mock(
        return_value=httpx.Response(
            200,
            text='<?xml version="1.0"?><error>Disabled</error>',
            headers={"Content-Type": "application/xml"},
        )
    )
    respx.get("https://timeout.jobs.personio.de/xml").mock(side_effect=httpx.ReadTimeout("timeout"))
    route_429 = respx.get("https://limited.jobs.personio.de/xml").mock(
        side_effect=[
            httpx.Response(429, headers={"Retry-After": "0"}),
            httpx.Response(
                200,
                text='<?xml version="1.0"?><workzag-jobs></workzag-jobs>',
                headers={"Content-Type": "application/xml"},
            ),
        ]
    )

    provider = PersonioProvider()
    client = OutboundHttpClient(max_retries=0)
    try:
        with pytest.raises(ProviderHttpError) as exc_info:
            _ = [
                raw
                async for raw in provider.list_postings(
                    PersonioConfig(company_slug="disabled"),
                    ProviderContext(http_client=client),
                )
            ]
        assert exc_info.value.status_code == 404
        assert "disabled" in str(exc_info.value).lower()

        for slug in ("htmlpage", "wrongroot"):
            with pytest.raises(ProviderPayloadError):
                _ = [
                    raw
                    async for raw in provider.list_postings(
                        PersonioConfig(company_slug=slug),
                        ProviderContext(http_client=client),
                    )
                ]

        with pytest.raises(httpx.ReadTimeout):
            _ = [
                raw
                async for raw in provider.list_postings(
                    PersonioConfig(company_slug="timeout"),
                    ProviderContext(http_client=client),
                )
            ]
    finally:
        await client.aclose()

    retry_client = OutboundHttpClient(max_retries=2, base_backoff_seconds=0.01)
    try:
        assert [
            raw
            async for raw in provider.list_postings(
                PersonioConfig(company_slug="limited"),
                ProviderContext(http_client=retry_client),
            )
        ] == []
        assert route_429.call_count == 2
    finally:
        await retry_client.aclose()

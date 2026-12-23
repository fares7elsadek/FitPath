import json

import httpx
import pytest
import respx

from app.modules.applications.infrastructure.job_url_extractor import HttpJobUrlExtractor
from app.modules.sources.infrastructure.providers.html_utils import html_to_text
from app.shared.domain.exceptions import ValidationException
from app.shared.infrastructure.http_client import OutboundHttpClient


def _make_client() -> OutboundHttpClient:
    return OutboundHttpClient(
        max_retries=0,
        resolver=lambda _: ["93.184.216.34"],
    )


@respx.mock
async def test_extract_greenhouse_eu_direct_api() -> None:
    respx.get("https://boards-api.greenhouse.io/v1/boards/navvis/jobs/4877693101").mock(
        return_value=httpx.Response(
            200,
            json={
                "id": 4877693101,
                "title": "Backend Engineer (m/w/d)",
                "absolute_url": "https://job-boards.eu.greenhouse.io/navvis/jobs/4877693101",
                "location": {"name": "Munich, Germany (Hybrid)"},
                "content": "<p>Build Python &amp; FastAPI services with relocation support.</p>",
            },
        )
    )
    client = _make_client()
    try:
        extractor = HttpJobUrlExtractor(client)
        res = await extractor.extract("https://job-boards.eu.greenhouse.io/navvis/jobs/4877693101")
        assert res.fetched is True
        assert res.source_method == "ats_api"
        assert res.company_name == "Navvis"
        assert res.job_title == "Backend Engineer (m/w/d)"
        assert res.work_mode == "hybrid"
        assert "FastAPI" in res.job_description
    finally:
        await client.aclose()


@respx.mock
async def test_extract_json_ld_career_page() -> None:
    html = """
    <html><head>
      <script type="application/ld+json">
      {
        "@context": "https://schema.org/",
        "@type": "JobPosting",
        "title": "Python Backend Developer",
        "hiringOrganization": {"@type": "Organization", "name": "Stripe"},
        "jobLocationType": "TELECOMMUTE",
        "jobLocation": {"@type": "Place", "address": {"addressLocality": "Dublin", "addressCountry": "IE"}},
        "description": "<p>Build distributed payment APIs in Python and Go with PostgreSQL and Docker.</p>"
      }
      </script>
    </head><body></body></html>
    """
    respx.get("https://stripe.com/jobs/listing/backend-dev").mock(
        return_value=httpx.Response(200, text=html)
    )
    client = _make_client()
    try:
        extractor = HttpJobUrlExtractor(client)
        res = await extractor.extract("https://stripe.com/jobs/listing/backend-dev")
        assert res.fetched is True
        assert res.partial is False
        assert res.source_method == "json_ld"
        assert res.company_name == "Stripe"
        assert res.job_title == "Python Backend Developer"
        assert res.work_mode == "remote"
        assert res.location_summary == "Dublin, IE"
        assert "distributed payment APIs" in res.job_description
    finally:
        await client.aclose()


@respx.mock
async def test_extract_linkedin_blocked_returns_graceful_manual_fallback() -> None:
    respx.get("https://www.linkedin.com/jobs/view/1234567890/").mock(
        return_value=httpx.Response(999, text="Request denied")
    )
    client = _make_client()
    try:
        extractor = HttpJobUrlExtractor(client)
        res = await extractor.extract("https://www.linkedin.com/jobs/view/1234567890/")
        assert res.fetched is False
        assert res.source_method == "failed"
        assert res.warning is not None
        assert "LinkedIn" in res.warning
        assert "manually" in res.warning
    finally:
        await client.aclose()


async def test_extract_blocks_ssrf_private_url() -> None:
    client = OutboundHttpClient(max_retries=0, resolver=lambda _: ["127.0.0.1"])
    try:
        extractor = HttpJobUrlExtractor(client)
        with pytest.raises(ValidationException):
            await extractor.extract("http://127.0.0.1:8000/internal")
    finally:
        await client.aclose()


@respx.mock
async def test_extract_json_ld_decodes_entity_and_double_encoded_html() -> None:
    encoded_description = (
        "&lt;p&gt;&lt;strong&gt;Junior Developer (C# / Blazor) | Competitive Salary | Dubai, UAE | "
        "Technology &amp;amp; Data&lt;/strong&gt;&lt;/p&gt;&lt;p&gt;&lt;br&gt;&lt;/p&gt;"
        "&lt;p&gt;&lt;strong&gt;Overview&lt;/strong&gt;&lt;/p&gt;"
        "&lt;p&gt;This role offers exposure to modern technologies including "
        "&lt;strong&gt;C#, Blazor, SQL Server, Azure, and data-focused solutions&lt;/strong&gt;, "
        "making it an ideal position.&lt;/p&gt;&lt;p&gt;&lt;br&gt;&lt;/p&gt;"
        "&lt;p&gt;&lt;strong&gt;Role &amp;amp; Responsibilities&lt;/strong&gt;&lt;/p&gt;"
        "&lt;ul&gt;&lt;li&gt;Build and maintain web-based applications&lt;/li&gt;"
        "&lt;li&gt;Write and optimise SQL queries&lt;/li&gt;&lt;/ul&gt;"
    )
    ld_json = json.dumps(
        {
            "@context": "https://schema.org/",
            "@type": "JobPosting",
            "title": "Junior Developer (C# / Blazor) &amp; Data",
            "hiringOrganization": {"@type": "Organization", "name": "Acme &amp; Co"},
            "jobLocation": {
                "@type": "Place",
                "address": {"addressLocality": "Dubai", "addressCountry": "AE"},
            },
            "description": encoded_description,
        }
    )
    html_page = (
        f'<html><head><script type="application/ld+json">{ld_json}</script></head><body></body></html>'
    )
    respx.get("https://jobs.example.com/dubai/junior-dev").mock(
        return_value=httpx.Response(200, text=html_page)
    )
    client = _make_client()
    try:
        extractor = HttpJobUrlExtractor(client)
        res = await extractor.extract("https://jobs.example.com/dubai/junior-dev")
        assert res.fetched is True
        assert res.source_method == "json_ld"
        assert res.job_title == "Junior Developer (C# / Blazor) & Data"
        assert res.company_name == "Acme & Co"

        desc = res.job_description
        assert "&lt;" not in desc
        assert "&gt;" not in desc
        assert "&amp;" not in desc
        assert "<p>" not in desc
        assert "<strong>" not in desc
        assert "Technology & Data" in desc
        assert "Role & Responsibilities" in desc
        assert (
            "including C#, Blazor, SQL Server, Azure, and data-focused solutions, making it an ideal position."
            in desc
        )
        assert "- Build and maintain web-based applications\n- Write and optimise SQL queries" in desc
    finally:
        await client.aclose()


def test_html_to_text_preserves_generics_and_plain_text_inequalities() -> None:
    assert (
        html_to_text("<p>Use List&lt;String&gt; with C# &amp; .NET</p>")
        == "Use List<String> with C# & .NET"
    )
    assert (
        html_to_text("Experience < 2 years &amp; Python\n\nRemote friendly")
        == "Experience < 2 years & Python\n\nRemote friendly"
    )

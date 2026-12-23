import httpx
import respx

from app.modules.companies.infrastructure.logo_resolver import (
    HttpCompanyLogoResolver,
    extract_logo_from_html,
    google_favicon_fallback,
    infer_company_domain,
)
from app.shared.infrastructure.http_client import OutboundHttpClient


def test_infer_company_domain_ignores_ats_hosts() -> None:
    assert infer_company_domain(website_domain="stripe.com") == "stripe.com"
    assert (
        infer_company_domain(website_domain=None, careers_url="https://acme.io/careers")
        == "acme.io"
    )
    assert (
        infer_company_domain(website_domain=None, careers_url="https://boards.greenhouse.io/stripe")
        is None
    )
    assert (
        infer_company_domain(website_domain=None, careers_url="https://jobs.ashbyhq.com/linear")
        is None
    )
    for ats_url in (
        "https://apply.workable.com/acme",
        "https://nordictech.recruitee.com/",
        "https://fjord.teamtailor.com/jobs.rss",
        "https://careers.smartrecruiters.com/GlobalRetail",
        "https://alpentech.jobs.personio.de/",
        "https://alpentech.jobs.personio.com/",
    ):
        assert infer_company_domain(website_domain=None, careers_url=ats_url) is None


def test_extract_logo_prefers_apple_touch_and_svg_icons() -> None:
    html = """
    <html><head>
      <link rel="shortcut icon" href="/favicon.ico" />
      <link rel="icon" type="image/png" sizes="32x32" href="/img/icon-32.png" />
      <link rel="apple-touch-icon" sizes="180x180" href="/img/apple-touch-icon.png" />
    </head></html>
    """
    assert (
        extract_logo_from_html(html, "https://stripe.com/")
        == "https://stripe.com/img/apple-touch-icon.png"
    )

    svg_html = """
    <html><head>
      <link rel="icon" href="/favicon.ico" />
      <link rel="icon" type="image/svg+xml" href="//cdn.example.com/brand.svg" />
    </head></html>
    """
    assert (
        extract_logo_from_html(svg_html, "https://example.com/")
        == "https://cdn.example.com/brand.svg"
    )


@respx.mock
async def test_http_logo_resolver_fetches_html_and_falls_back_on_error() -> None:
    respx.get("https://stripe.com").mock(
        return_value=httpx.Response(
            200,
            text='<head><link rel="apple-touch-icon" href="/apple-icon.png" /></head>',
        )
    )
    respx.get("https://blocked.example.com").mock(return_value=httpx.Response(403))

    client = OutboundHttpClient(
        max_retries=0,
        resolver=lambda host: ["127.0.0.1"] if host == "internal.test" else ["93.184.216.34"],
    )
    resolver = HttpCompanyLogoResolver(http_client=client)
    try:
        assert await resolver.resolve_logo_url(website_domain="stripe.com") == (
            "https://stripe.com/apple-icon.png"
        )
        assert await resolver.resolve_logo_url(website_domain="blocked.example.com") == (
            google_favicon_fallback("blocked.example.com")
        )
        # SSRF-blocked domain returns None (never falls back or probes internal hosts)
        assert await resolver.resolve_logo_url(website_domain="internal.test") is None
    finally:
        await client.aclose()

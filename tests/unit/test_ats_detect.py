import httpx
import pytest
import respx

from app.modules.sources.domain.entities.source_entity import ProviderKind
from app.modules.sources.infrastructure.providers.detect import (
    detect_from_html,
    detect_from_url_only,
    detect_source_from_url,
)
from app.shared.infrastructure.http_client import OutboundHttpClient


@pytest.mark.parametrize(
    ("url", "kind", "key", "cfg"),
    [
        (
            "https://boards.greenhouse.io/stripe",
            ProviderKind.GREENHOUSE,
            "stripe",
            {"board_token": "stripe"},
        ),
        (
            "https://job-boards.greenhouse.io/Anthropic/jobs/12345",
            ProviderKind.GREENHOUSE,
            "anthropic",
            {"board_token": "Anthropic"},
        ),
        (
            "https://boards.greenhouse.io/embed/job_board?for=airbnb",
            ProviderKind.GREENHOUSE,
            "airbnb",
            {"board_token": "airbnb"},
        ),
        (
            "https://job-boards.eu.greenhouse.io/navvis",
            ProviderKind.GREENHOUSE,
            "navvis",
            {"board_token": "navvis"},
        ),
        (
            "https://boards.eu.greenhouse.io/n26/jobs/98765",
            ProviderKind.GREENHOUSE,
            "n26",
            {"board_token": "n26"},
        ),
        (
            "https://job-boards.us.greenhouse.io/acme",
            ProviderKind.GREENHOUSE,
            "acme",
            {"board_token": "acme"},
        ),
        (
            "https://boards.eu.greenhouse.io/embed/job_board?for=celonis",
            ProviderKind.GREENHOUSE,
            "celonis",
            {"board_token": "celonis"},
        ),
        (
            "https://boards-api.greenhouse.io/v1/boards/navvis/jobs",
            ProviderKind.GREENHOUSE,
            "navvis",
            {"board_token": "navvis"},
        ),
        (
            "https://jobs.lever.co/figma",
            ProviderKind.LEVER,
            "figma",
            {"site": "figma", "region": "us"},
        ),
        (
            "https://jobs.us.lever.co/figma",
            ProviderKind.LEVER,
            "figma",
            {"site": "figma", "region": "us"},
        ),
        (
            "https://jobs.eu.lever.co/spotify/abc-123",
            ProviderKind.LEVER,
            "eu:spotify",
            {"site": "spotify", "region": "eu"},
        ),
        (
            "https://jobs.ashbyhq.com/linear",
            ProviderKind.ASHBY,
            "linear",
            {"board_name": "linear"},
        ),
    ],
)
def test_detect_from_url_only(
    url: str,
    kind: ProviderKind,
    key: str,
    cfg: dict[str, str],
) -> None:
    detected = detect_from_url_only(url)
    assert detected is not None
    assert detected.provider_kind == kind
    assert detected.provider_key == key
    assert detected.config == cfg
    assert detected.confidence == "direct_url"


def test_detect_from_html_embeds() -> None:
    gh_html = (
        '<html><body><script src="https://boards.greenhouse.io/embed/job_board/js?for=datadog">'
        "</script></body></html>"
    )
    gh = detect_from_html(gh_html)
    assert gh is not None
    assert gh.provider_kind == ProviderKind.GREENHOUSE
    assert gh.provider_key == "datadog"

    gh_eu_html = (
        '<html><body><a href="https://job-boards.eu.greenhouse.io/navvis">Careers</a></body></html>'
    )
    gh_eu = detect_from_html(gh_eu_html)
    assert gh_eu is not None
    assert gh_eu.provider_kind == ProviderKind.GREENHOUSE
    assert gh_eu.provider_key == "navvis"

    ashby_html = '<html><body><iframe src="https://jobs.ashbyhq.com/vercel"></iframe></body></html>'
    ashby = detect_from_html(ashby_html)
    assert ashby is not None
    assert ashby.provider_kind == ProviderKind.ASHBY
    assert ashby.provider_key == "vercel"

    plain_html = "<html><body><h1>No ATS here</h1></body></html>"
    assert detect_from_html(plain_html) is None


@respx.mock
async def test_detect_source_from_url_fetches_embed_html() -> None:
    respx.get("https://acme.example.com/careers").mock(
        return_value=httpx.Response(
            200,
            text='<a href="https://jobs.lever.co/acme-corp">Open roles</a>',
        )
    )
    client = OutboundHttpClient(
        max_retries=0,
        resolver=lambda _: ["93.184.216.34"],
    )
    try:
        detected = await detect_source_from_url("https://acme.example.com/careers", client)
        assert detected is not None
        assert detected.provider_kind == ProviderKind.LEVER
        assert detected.provider_key == "acme-corp"
        assert detected.confidence == "html_embed"
    finally:
        await client.aclose()

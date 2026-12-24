import asyncio
from typing import Any

from ats_scrapers.exceptions import CompanyNotFoundError
from ats_scrapers.models import ATSType
from ats_scrapers.models import Job as AtsJob
from ats_scrapers.scrapers.base import BaseScraper, ScraperRegistry
import httpx
from pydantic import HttpUrl, ValidationError
import pytest
import respx

from app.modules.sources.domain.entities.source_entity import ProviderKind
from app.modules.sources.domain.providers.base import (
    ProviderContext,
    ProviderError,
    ProviderHttpError,
)
from app.modules.sources.domain.providers.registry import (
    ProviderRegistry,
    default_provider_registry,
)
import app.modules.sources.infrastructure.providers  # noqa: F401
from app.modules.sources.infrastructure.providers.ats_scrapers import (
    ATS_SCRAPER_SPECS,
    NATIVE_PROVIDER_KINDS,
    AtsScraperConfig,
    AtsScrapersProvider,
    register_ats_scraper_providers,
)
from app.shared.infrastructure.http_client import OutboundHttpClient


def test_native_providers_are_preserved_and_excluded_ats_not_registered() -> None:
    for native_kind in NATIVE_PROVIDER_KINDS:
        provider = default_provider_registry.get(native_kind)
        assert not isinstance(provider, AtsScrapersProvider)

    supported_values = {k.value for k in default_provider_registry.supported_kinds()}
    # Excluded: experimental oracle, single-source multi-employer feeds, browser-only, gov/job boards
    for excluded in (
        "oracle",
        "workable_marketplace",
        "avature",
        "apploi",
        "higherme",
        "harri",
        "betterteam",
        "refline",
        "meta",
        "tesla",
        "usajobs",
        "remoteok",
    ):
        assert excluded not in supported_values

    # Tier 1 mainstream providers are registered by default
    for expected in (
        ProviderKind.WORKDAY,
        ProviderKind.BAMBOOHR,
        ProviderKind.BREEZY,
        ProviderKind.ICIMS,
        ProviderKind.RIPPLING,
        ProviderKind.GEM,
        ProviderKind.PINPOINT,
        ProviderKind.ADP,
        ProviderKind.CORNERSTONE,
        ProviderKind.SUCCESSFACTORS,
        ProviderKind.RECRUITERBOX,
    ):
        assert isinstance(default_provider_registry.get(expected), AtsScrapersProvider)


def test_register_respects_enabled_tier_and_httpcloak_flags() -> None:
    empty_reg = ProviderRegistry()
    assert register_ats_scraper_providers(empty_reg, enabled=False) == []
    assert empty_reg.supported_kinds() == []

    no_cloak_reg = ProviderRegistry()
    registered = register_ats_scraper_providers(
        no_cloak_reg, enabled=True, max_tier=1, allow_httpcloak=False
    )
    assert ProviderKind.WORKDAY not in registered
    assert ProviderKind.BAMBOOHR in registered

    tier2_reg = ProviderRegistry()
    t2_registered = register_ats_scraper_providers(
        tier2_reg, enabled=True, max_tier=2, allow_httpcloak=True
    )
    assert ProviderKind.GUPY in t2_registered
    assert ProviderKind.DARWINBOX in t2_registered
    assert len(t2_registered) > len(registered)


def test_config_validation_and_provider_key_normalization() -> None:
    workday_provider = AtsScrapersProvider(ATS_SCRAPER_SPECS[ProviderKind.WORKDAY])
    with pytest.raises(ValidationError):
        workday_provider.config_model.model_validate({"target": "bare-slug-not-url"})

    wd_cfg = workday_provider.config_model.model_validate(
        {"target": "https://Acme.wd5.myworkdayjobs.com/External/"}
    )
    assert (
        workday_provider.build_provider_key(wd_cfg)
        == "acme.wd5.myworkdayjobs.com/external"
    )

    csod_provider = AtsScrapersProvider(ATS_SCRAPER_SPECS[ProviderKind.CORNERSTONE])
    csod_cfg = csod_provider.config_model.model_validate(
        {"target": "henkel", "options": {"site_id": "4"}}
    )
    assert isinstance(csod_cfg, AtsScraperConfig)
    assert csod_cfg.options == {"site_id": 4}
    assert csod_provider.build_provider_key(csod_cfg) == "henkel:site_id=4"

    with pytest.raises(ValidationError):
        csod_provider.config_model.model_validate(
            {"target": "henkel", "options": {"unknown_opt": "x"}}
        )


async def test_adapter_preflight_blocks_ssrf_targets() -> None:
    workday_provider = AtsScrapersProvider(ATS_SCRAPER_SPECS[ProviderKind.WORKDAY])
    cfg = workday_provider.config_model.model_validate(
        {"target": "http://127.0.0.1/External"}
    )
    client = OutboundHttpClient(max_retries=0)
    ctx = ProviderContext(http_client=client)
    try:
        with pytest.raises(ProviderError, match="SSRF"):
            _ = [p async for p in workday_provider.list_postings(cfg, ctx)]
    finally:
        await client.aclose()


async def test_adapter_fetches_dedupes_counts_requests_and_handles_timeout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class _FakePinpointScraper(BaseScraper):
        ats = ATSType.PINPOINT

        async def afetch(self) -> list[AtsJob]:
            return [
                AtsJob(
                    url=HttpUrl("https://acme.pinpointhq.com/postings/1"),
                    title="Backend Engineer",
                    company="Acme",
                    ats_type=ATSType.PINPOINT,
                    ats_id="1",
                    description="<p>Build APIs</p>",
                ),
                # Duplicate ats_id should be deduplicated
                AtsJob(
                    url=HttpUrl("https://acme.pinpointhq.com/postings/1"),
                    title="Backend Engineer Duplicate",
                    company="Acme",
                    ats_type=ATSType.PINPOINT,
                    ats_id="1",
                ),
                # Blank title should be skipped
                AtsJob(
                    url=HttpUrl("https://acme.pinpointhq.com/postings/2"),
                    title="   ",
                    company="Acme",
                    ats_type=ATSType.PINPOINT,
                    ats_id="2",
                ),
            ]

    monkeypatch.setattr(ScraperRegistry, "get", classmethod(lambda cls, ats: _FakePinpointScraper))

    provider = AtsScrapersProvider(ATS_SCRAPER_SPECS[ProviderKind.PINPOINT])
    cfg = provider.config_model.model_validate({"target": "acme"})
    client = OutboundHttpClient(max_retries=0)
    ctx = ProviderContext(http_client=client)
    try:
        postings = [p async for p in provider.list_postings(cfg, ctx)]
        assert len(postings) == 1
        assert postings[0].external_id == "1"
        assert ctx.http_requests >= 1
        norm = provider.normalize(postings[0])
        assert norm.title == "Backend Engineer"
        assert norm.description_text == "Build APIs"
    finally:
        await client.aclose()


async def test_adapter_translates_timeout_and_not_found(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class _SlowScraper(BaseScraper):
        ats = ATSType.PINPOINT

        async def afetch(self) -> list[AtsJob]:
            await asyncio.sleep(5)
            return []

    class _MissingScraper(BaseScraper):
        ats = ATSType.PINPOINT

        async def afetch(self) -> list[AtsJob]:
            raise CompanyNotFoundError("Pinpoint board missing")

    provider = AtsScrapersProvider(
        ATS_SCRAPER_SPECS[ProviderKind.PINPOINT],
        scan_timeout_seconds=0.05,
    )
    cfg = provider.config_model.model_validate({"target": "acme"})
    client = OutboundHttpClient(max_retries=0)
    try:
        monkeypatch.setattr(ScraperRegistry, "get", classmethod(lambda cls, ats: _SlowScraper))
        with pytest.raises(ProviderError, match="timed out"):
            _ = [p async for p in provider.list_postings(cfg, ProviderContext(http_client=client))]

        monkeypatch.setattr(ScraperRegistry, "get", classmethod(lambda cls, ats: _MissingScraper))
        with pytest.raises(ProviderHttpError) as exc_info:
            _ = [p async for p in provider.list_postings(cfg, ProviderContext(http_client=client))]
        assert exc_info.value.status_code == 404
    finally:
        await client.aclose()


@respx.mock
async def test_fitpath_httpx_transport_routes_real_scraper_through_outbound_client() -> None:
    payload: dict[str, Any] = {
        "data": [
            {
                "id": "job-101",
                "title": "Staff Platform Engineer",
                "url": "https://acme.pinpointhq.com/en/postings/job-101",
                "employment_type": "full_time",
                "workplace_type": "remote",
                "description": "<p>Own our Kubernetes platform.</p>",
                "location": {"city": "London", "country": "United Kingdom"},
                "job": {"department": {"name": "Infrastructure"}},
            }
        ]
    }
    respx.get("https://acme.pinpointhq.com/postings.json").mock(
        return_value=httpx.Response(200, json=payload)
    )

    provider = AtsScrapersProvider(ATS_SCRAPER_SPECS[ProviderKind.PINPOINT])
    cfg = provider.config_model.model_validate({"target": "acme"})
    client = OutboundHttpClient(max_retries=0, resolver=lambda _: ["93.184.216.34"])
    ctx = ProviderContext(http_client=client)
    try:
        postings = [p async for p in provider.list_postings(cfg, ctx)]
        assert len(postings) == 1
        assert ctx.http_requests == 1
        norm = provider.normalize(postings[0])
        assert norm.external_id == "job-101"
        assert norm.title == "Staff Platform Engineer"
        assert "Own our Kubernetes platform." in norm.description_text
    finally:
        await client.aclose()

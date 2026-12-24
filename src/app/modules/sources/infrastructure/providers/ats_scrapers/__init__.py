"""Integration adapter layer bridging kalil0321/ats-scrapers into FitPath."""

from app.modules.sources.infrastructure.providers.ats_scrapers.adapter import (
    AtsScraperConfig,
    AtsScrapersProvider,
    register_ats_scraper_providers,
)
from app.modules.sources.infrastructure.providers.ats_scrapers.catalog import (
    ATS_SCRAPER_SPECS,
    NATIVE_PROVIDER_KINDS,
    AtsScraperSpec,
    ProviderConfigFieldSpec,
    ProviderMetadata,
    get_enabled_specs,
    get_spec_for_ats_type,
    list_provider_metadata,
)

__all__ = [
    "ATS_SCRAPER_SPECS",
    "NATIVE_PROVIDER_KINDS",
    "AtsScraperConfig",
    "AtsScraperSpec",
    "AtsScrapersProvider",
    "ProviderConfigFieldSpec",
    "ProviderMetadata",
    "get_enabled_specs",
    "get_spec_for_ats_type",
    "list_provider_metadata",
    "register_ats_scraper_providers",
]

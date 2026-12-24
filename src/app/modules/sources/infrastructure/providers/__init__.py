"""Importing this module registers all built-in and enabled ats-scrapers job source providers."""

from app.modules.sources.infrastructure.providers.ashby import AshbyProvider
from app.modules.sources.infrastructure.providers.ats_scrapers import (
    register_ats_scraper_providers,
)
from app.modules.sources.infrastructure.providers.greenhouse import GreenhouseProvider
from app.modules.sources.infrastructure.providers.lever import LeverProvider
from app.modules.sources.infrastructure.providers.personio import PersonioProvider
from app.modules.sources.infrastructure.providers.recruitee import RecruiteeProvider
from app.modules.sources.infrastructure.providers.smartrecruiters import (
    SmartRecruitersProvider,
)
from app.modules.sources.infrastructure.providers.teamtailor import TeamtailorProvider
from app.modules.sources.infrastructure.providers.workable import WorkableProvider

# Native FitPath providers above are always registered first; ats-scrapers only
# registers additional per-company ATS providers that are not implemented natively.
register_ats_scraper_providers()

__all__ = [
    "AshbyProvider",
    "GreenhouseProvider",
    "LeverProvider",
    "PersonioProvider",
    "RecruiteeProvider",
    "SmartRecruitersProvider",
    "TeamtailorProvider",
    "WorkableProvider",
    "register_ats_scraper_providers",
]

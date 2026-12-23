"""Importing this module registers all built-in job source providers."""

from app.modules.sources.infrastructure.providers.ashby import AshbyProvider
from app.modules.sources.infrastructure.providers.greenhouse import GreenhouseProvider
from app.modules.sources.infrastructure.providers.lever import LeverProvider
from app.modules.sources.infrastructure.providers.personio import PersonioProvider
from app.modules.sources.infrastructure.providers.recruitee import RecruiteeProvider
from app.modules.sources.infrastructure.providers.smartrecruiters import (
    SmartRecruitersProvider,
)
from app.modules.sources.infrastructure.providers.teamtailor import TeamtailorProvider
from app.modules.sources.infrastructure.providers.workable import WorkableProvider

__all__ = [
    "AshbyProvider",
    "GreenhouseProvider",
    "LeverProvider",
    "PersonioProvider",
    "RecruiteeProvider",
    "SmartRecruitersProvider",
    "TeamtailorProvider",
    "WorkableProvider",
]

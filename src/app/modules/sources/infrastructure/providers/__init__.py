"""Importing this module registers all built-in job source providers."""

from app.modules.sources.infrastructure.providers.ashby import AshbyProvider
from app.modules.sources.infrastructure.providers.greenhouse import GreenhouseProvider
from app.modules.sources.infrastructure.providers.lever import LeverProvider

__all__ = ["AshbyProvider", "GreenhouseProvider", "LeverProvider"]

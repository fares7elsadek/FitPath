from app.modules.sources.domain.entities.source_entity import ProviderKind
from app.modules.sources.domain.providers.base import JobSourceProvider
from app.shared.domain.exceptions import ValidationException


class ProviderRegistry:
    def __init__(self) -> None:
        self._providers: dict[ProviderKind, JobSourceProvider] = {}

    def register(self, provider: JobSourceProvider) -> None:
        self._providers[provider.kind] = provider

    def get(self, kind: ProviderKind) -> JobSourceProvider:
        provider = self._providers.get(kind)
        if provider is None:
            raise ValidationException(f"Unsupported or unregistered provider kind: '{kind}'.")
        return provider

    def supported_kinds(self) -> list[ProviderKind]:
        return list(self._providers.keys())


default_provider_registry = ProviderRegistry()


def register_provider[P: type[JobSourceProvider]](cls: P) -> P:
    """Class decorator registering a provider instance in the default registry."""
    default_provider_registry.register(cls())
    return cls

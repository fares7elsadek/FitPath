"""Generic JobSourceProvider adapter wrapping kalil0321/ats-scrapers."""

import asyncio
from collections.abc import AsyncIterator
import hashlib
import importlib.util
import inspect
import logging
from typing import Any, ClassVar
from urllib.parse import parse_qsl, urlencode, urlparse

from ats_scrapers.scrapers import BaseScraper, ScraperRegistry
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.config import get_settings
from app.modules.sources.domain.entities.posting_dto import (
    NormalizedPosting,
    RawPosting,
)
from app.modules.sources.domain.entities.source_entity import ProviderKind
from app.modules.sources.domain.providers.base import (
    ProviderContext,
    ProviderError,
)
from app.modules.sources.domain.providers.registry import (
    ProviderRegistry,
    default_provider_registry,
)
from app.modules.sources.infrastructure.providers.ats_scrapers.catalog import (
    AtsScraperSpec,
    get_enabled_specs,
)
from app.modules.sources.infrastructure.providers.ats_scrapers.mapper import (
    map_ats_exception,
    map_ats_job_to_raw_posting,
    map_raw_payload_to_normalized_posting,
)
from app.modules.sources.infrastructure.providers.ats_scrapers.transport import (
    FitPathHttpxTransport,
)
from app.shared.domain.exceptions import ValidationException
from app.shared.domain.ssrf import validate_outbound_url

logger = logging.getLogger(__name__)


class AtsScraperConfig(BaseModel):
    """Generic validated configuration for any ats-scrapers-backed ATS provider."""

    model_config = ConfigDict(extra="forbid")

    target: str = Field(min_length=1, max_length=2048)
    options: dict[str, Any] = Field(default_factory=dict)
    include_descriptions: bool = True

    @model_validator(mode="after")
    def _clean_target(self) -> "AtsScraperConfig":
        cleaned = self.target.strip()
        if not cleaned:
            raise ValueError("'target' must not be empty.")
        if cleaned.startswith(("http://", "https://")):
            parsed = urlparse(cleaned)
            if parsed.scheme.lower() not in {"http", "https"} or not parsed.hostname:
                raise ValueError("'target' URL must be a valid http(s) URL.")
            if parsed.username or parsed.password:
                raise ValueError("'target' URL must not contain embedded credentials.")
        self.target = cleaned
        return self


def _normalize_target_key(target: str) -> str:
    """Create a deterministic, VARCHAR(255)-safe key from a slug or URL target."""
    cleaned = target.strip()
    if cleaned.startswith(("http://", "https://")):
        parsed = urlparse(cleaned)
        host = (parsed.hostname or "").lower()
        path = parsed.path.rstrip("/")
        query_items = sorted((k.lower(), v) for k, v in parse_qsl(parsed.query, keep_blank_values=False))
        query_str = f"?{urlencode(query_items)}" if query_items else ""
        normalized = f"{host}{path.lower()}{query_str}"
    else:
        normalized = cleaned.lower().strip("/")

    if len(normalized) <= 255:
        return normalized
    digest = hashlib.sha256(normalized.encode("utf-8")).hexdigest()[:32]
    return f"{normalized[:220]}:{digest}"


def _has_cloakbrowser() -> bool:
    """Return True when the optional cloakbrowser package is installed."""
    return importlib.util.find_spec("cloakbrowser") is not None


def _build_config_model_for_spec(spec: AtsScraperSpec) -> type[AtsScraperConfig]:
    """Create a spec-aware config model enforcing allowed options & URL requirements."""
    allowed_option_names = frozenset(field.name for field in spec.extra_options)
    option_types = {field.name: field.field_type for field in spec.extra_options}
    default_target = spec.default_target

    class _SpecConfig(AtsScraperConfig):
        target: str = (
            Field(default=default_target, max_length=2048)
            if default_target is not None
            else Field(min_length=1, max_length=2048)
        )

        @model_validator(mode="before")
        @classmethod
        def _apply_default_target(cls, data: Any) -> Any:
            if default_target is not None and isinstance(data, dict):
                raw_target = data.get("target")
                if raw_target is None or (isinstance(raw_target, str) and not raw_target.strip()):
                    data = dict(data)
                    data["target"] = default_target
            return data

        @model_validator(mode="after")
        def _validate_spec(self) -> "_SpecConfig":
            if spec.input_mode == "url" and not self.target.startswith(("http://", "https://")):
                raise ValueError(
                    f"'{spec.display_name}' requires a full http(s) board URL as 'target'."
                )
            unknown = set(self.options) - allowed_option_names
            if unknown:
                raise ValueError(
                    f"Unsupported options for '{spec.kind.value}': {sorted(unknown)}. "
                    f"Allowed: {sorted(allowed_option_names)}."
                )
            coerced: dict[str, Any] = {}
            for key, raw_val in self.options.items():
                if raw_val is None or raw_val == "":
                    continue
                expected = option_types[key]
                if expected == "integer":
                    try:
                        coerced[key] = int(raw_val)
                    except (TypeError, ValueError) as exc:
                        raise ValueError(f"Option '{key}' must be an integer.") from exc
                elif expected == "boolean":
                    if isinstance(raw_val, str):
                        coerced[key] = raw_val.strip().lower() in {"1", "true", "yes", "on"}
                    else:
                        coerced[key] = bool(raw_val)
                elif expected == "url":
                    val_str = str(raw_val).strip()
                    parsed = urlparse(val_str)
                    if parsed.scheme.lower() not in {"http", "https"} or not parsed.hostname:
                        raise ValueError(f"Option '{key}' must be a valid http(s) URL.")
                    coerced[key] = val_str
                else:
                    coerced[key] = str(raw_val).strip()
            self.options = coerced
            return self

    _SpecConfig.__name__ = f"{spec.kind.name.title().replace('_', '')}AtsConfig"
    return _SpecConfig


class AtsScrapersProvider:
    """Adapter presenting a single ats-scrapers platform as a FitPath JobSourceProvider."""

    kind: ClassVar[ProviderKind]
    config_model: ClassVar[type[BaseModel]]

    def __init__(
        self,
        spec: AtsScraperSpec,
        *,
        scan_timeout_seconds: float = 180.0,
        default_include_descriptions: bool = True,
        allow_httpcloak: bool = True,
    ) -> None:
        self.spec = spec
        self.kind = spec.kind  # type: ignore[misc]
        self.config_model = _build_config_model_for_spec(spec)  # type: ignore[misc]
        self._scan_timeout_seconds = scan_timeout_seconds
        self._default_include_descriptions = default_include_descriptions
        self._allow_httpcloak = allow_httpcloak

    def build_provider_key(self, config: BaseModel) -> str:
        assert isinstance(config, AtsScraperConfig)
        base = _normalize_target_key(config.target)
        if not config.options:
            return base
        opts = ":".join(f"{k}={str(v).strip().lower()}" for k, v in sorted(config.options.items()))
        combined = f"{base}:{opts}"
        if len(combined) <= 255:
            return combined
        digest = hashlib.sha256(combined.encode("utf-8")).hexdigest()[:32]
        return f"{combined[:220]}:{digest}"

    def _preflight_ssrf(self, config: AtsScraperConfig, ctx: ProviderContext) -> None:
        """Validate any caller-supplied URLs before handing control to ats-scrapers."""
        resolver = ctx.http_client._resolver
        for candidate in (
            config.target,
            config.options.get("base_url"),
            config.options.get("sitemap"),
        ):
            if isinstance(candidate, str) and candidate.startswith(("http://", "https://")):
                try:
                    validate_outbound_url(candidate, resolve_host=True, resolver=resolver)
                except ValidationException as exc:
                    raise ProviderError(
                        f"SSRF check blocked target URL for {self.spec.display_name}: {exc.message}"
                    ) from exc

    def _instantiate_scraper(
        self,
        config: AtsScraperConfig,
        ctx: ProviderContext,
    ) -> tuple[BaseScraper, bool]:
        """Build the underlying ats-scrapers BaseScraper with safe FitPath options.

        Returns ``(scraper, uses_transport)``.
        """
        scraper_cls = ScraperRegistry.get(self.spec.ats_type)
        sig = inspect.signature(scraper_cls.__init__)
        params = sig.parameters
        accepts_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values())

        kwargs: dict[str, Any] = {}
        include_desc = config.include_descriptions and self._default_include_descriptions
        if accepts_var_kw or "include_descriptions" in params:
            kwargs["include_descriptions"] = include_desc
        if accepts_var_kw or "timeout" in params:
            kwargs["timeout"] = min(30.0, self._scan_timeout_seconds)
        if self.spec.supports_max_fetch_seconds and (
            accepts_var_kw or "max_fetch_seconds" in params
        ):
            kwargs["max_fetch_seconds"] = max(30.0, self._scan_timeout_seconds - 10.0)

        for opt_key, opt_val in config.options.items():
            if accepts_var_kw or opt_key in params:
                kwargs[opt_key] = opt_val

        # Route HTTP through FitPath's OutboundHttpClient unless this provider requires httpcloak
        # (httpcloak uses a custom TLS/h2 stack and cannot use an httpx.AsyncBaseTransport).
        use_transport = not (self.spec.requires_cloak and self._allow_httpcloak)
        transport = FitPathHttpxTransport(ctx, validate_ssrf=True, resolve_host=True) if use_transport else None

        if transport is not None and (accepts_var_kw or "transport" in params):
            kwargs["transport"] = transport

        scraper = scraper_cls(config.target, **kwargs)
        if transport is not None and getattr(scraper, "transport", None) is None:
            scraper.transport = transport

        return scraper, use_transport

    async def list_postings(
        self,
        config: BaseModel,
        ctx: ProviderContext,
    ) -> AsyncIterator[RawPosting]:
        assert isinstance(config, AtsScraperConfig)
        label = f"{self.spec.display_name} ({config.target})"

        self._preflight_ssrf(config, ctx)

        try:
            scraper, uses_transport = self._instantiate_scraper(config, ctx)
            jobs = await asyncio.wait_for(
                scraper.afetch(),
                timeout=self._scan_timeout_seconds,
            )
        except Exception as exc:
            raise map_ats_exception(exc, label=label) from exc

        # If a scraper bypassed FitPathHttpxTransport (e.g. httpcloak or direct httpx client),
        # record at least 1 logical request so ScanRun.http_requests is non-zero.
        if not uses_transport or ctx.http_requests == 0:
            ctx.http_requests = max(ctx.http_requests, 1)

        seen_ids: set[str] = set()
        for job in jobs:
            title = (job.title or "").strip()
            if not title:
                logger.warning("Skipping untitled job from %s: url=%s", label, job.url)
                continue
            raw = map_ats_job_to_raw_posting(job)
            if raw.external_id in seen_ids:
                continue
            seen_ids.add(raw.external_id)
            yield raw

    def normalize(self, raw: RawPosting) -> NormalizedPosting:
        return map_raw_payload_to_normalized_posting(raw)


def register_ats_scraper_providers(
    registry: ProviderRegistry | None = None,
    *,
    enabled: bool | None = None,
    max_tier: int | None = None,
    scan_timeout_seconds: float | None = None,
    include_descriptions: bool | None = None,
    allow_httpcloak: bool | None = None,
    allow_browser: bool | None = None,
) -> list[ProviderKind]:
    """Register enabled ats-scrapers providers into FitPath's ProviderRegistry.

    Never overwrites already-registered native FitPath providers, skips any
    provider whose scraper class is unavailable in the installed library version,
    and gates browser-only scrapers behind ``allow_browser`` + ``cloakbrowser`` availability.
    """
    target_registry = registry or default_provider_registry

    if (
        enabled is None
        or max_tier is None
        or scan_timeout_seconds is None
        or include_descriptions is None
        or allow_httpcloak is None
        or allow_browser is None
    ):
        try:
            settings = get_settings()
        except Exception:
            # Allow importing providers module in unit tests without full .env configured
            settings = None
        if enabled is None:
            enabled = settings.ats_scrapers_enabled if settings is not None else True
        if max_tier is None:
            max_tier = settings.ats_scrapers_max_tier if settings is not None else 3
        if scan_timeout_seconds is None:
            scan_timeout_seconds = (
                settings.ats_scrapers_scan_timeout_seconds if settings is not None else 180.0
            )
        if include_descriptions is None:
            include_descriptions = (
                settings.ats_scrapers_include_descriptions if settings is not None else True
            )
        if allow_httpcloak is None:
            allow_httpcloak = (
                settings.ats_scrapers_allow_httpcloak if settings is not None else True
            )
        if allow_browser is None:
            setting_browser = (
                settings.ats_scrapers_allow_browser if settings is not None else True
            )
            allow_browser = setting_browser and _has_cloakbrowser()

    if not enabled:
        return []

    existing_kinds = set(target_registry.supported_kinds())
    registered: list[ProviderKind] = []

    for spec in get_enabled_specs(
        max_tier=max_tier,
        allow_httpcloak=allow_httpcloak,
        allow_browser=allow_browser,
    ):
        if spec.kind in existing_kinds:
            continue
        if not ScraperRegistry.has_scraper(spec.ats_type):
            logger.debug(
                "Skipping ats-scrapers provider '%s': not available in installed version.",
                spec.ats_type,
            )
            continue
        provider = AtsScrapersProvider(
            spec,
            scan_timeout_seconds=scan_timeout_seconds,
            default_include_descriptions=include_descriptions,
            allow_httpcloak=allow_httpcloak,
        )
        target_registry.register(provider)
        registered.append(spec.kind)

    return registered

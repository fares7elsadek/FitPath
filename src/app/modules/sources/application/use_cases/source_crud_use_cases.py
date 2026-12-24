import asyncio
from dataclasses import dataclass
import logging
from typing import Any, Literal
from uuid import UUID

from pydantic import ValidationError

from app.config import Settings
from app.modules.companies.application.use_cases.company_use_cases import CompanyService
from app.modules.sources.domain.entities.source_entity import (
    JobSource,
    ProviderKind,
    ScanRun,
)
from app.modules.sources.domain.providers.registry import (
    ProviderRegistry,
    default_provider_registry,
)
from app.modules.sources.domain.repository.scan_run_repository import ScanRunRepository
from app.modules.sources.domain.repository.source_repository import JobSourceRepository
from app.modules.sources.domain.services.queue import ScanQueue
from app.modules.sources.infrastructure.providers.ats_scrapers.catalog import (
    ProviderMetadata,
    list_provider_metadata,
)
from app.modules.sources.infrastructure.providers.detect import (
    DetectedSource,
    detect_source_from_url,
)
from app.shared.domain.clock import Clock, SystemClock
from app.shared.domain.exceptions import (
    DuplicateException,
    NotFoundException,
    ValidationException,
)
from app.shared.domain.pagination import Page, PageParams
from app.shared.domain.uow import UnitOfWork
from app.shared.infrastructure.http_client import OutboundHttpClient

logger = logging.getLogger(__name__)

_BULK_DETECT_CONCURRENCY = 5


@dataclass(frozen=True, slots=True)
class BulkCreateItemResult:
    url: str
    status: Literal["created", "duplicate", "failed"]
    provider_kind: ProviderKind | None = None
    provider_key: str | None = None
    display_name: str | None = None
    source_id: UUID | None = None
    scan_enqueued: bool = False
    error: str | None = None


@dataclass(frozen=True, slots=True)
class BulkCreateSummary:
    total: int
    created: int
    duplicates: int
    failed: int
    scans_enqueued: int
    results: list[BulkCreateItemResult]


class SourceService:
    def __init__(
        self,
        *,
        source_repo: JobSourceRepository,
        scan_run_repo: ScanRunRepository,
        company_service: CompanyService,
        http_client: OutboundHttpClient,
        scan_queue: ScanQueue,
        uow: UnitOfWork,
        settings: Settings,
        registry: ProviderRegistry | None = None,
        clock: Clock | None = None,
    ) -> None:
        self.source_repo = source_repo
        self.scan_run_repo = scan_run_repo
        self.company_service = company_service
        self.http_client = http_client
        self.scan_queue = scan_queue
        self.uow = uow
        self.settings = settings
        self.registry = registry or default_provider_registry
        self.clock: Clock = clock or SystemClock()

    def list_supported_providers(self) -> list[ProviderMetadata]:
        return list_provider_metadata(self.registry.supported_kinds())

    async def detect_source(self, url: str) -> DetectedSource:
        detected = await detect_source_from_url(url, self.http_client, registry=self.registry)
        if detected is None:
            raise ValidationException(
                "Could not detect a supported ATS from this URL. "
                "Try switching to Manual ATS configuration."
            )
        return detected

    async def create_source(
        self,
        *,
        provider_kind: ProviderKind | None = None,
        config: dict[str, Any] | None = None,
        careers_url: str | None = None,
        display_name: str | None = None,
        company_id: UUID | None = None,
        enabled: bool = True,
        scan_interval_minutes: int | None = None,
    ) -> JobSource:
        interval = (
            scan_interval_minutes
            if scan_interval_minutes is not None
            else self.settings.scanner_default_interval_minutes
        )
        if interval < self.settings.scanner_min_interval_minutes:
            raise ValidationException(
                f"scan_interval_minutes must be at least {self.settings.scanner_min_interval_minutes}."
            )

        detected: DetectedSource | None = None
        resolved_kind = provider_kind
        resolved_config = dict(config or {})

        if resolved_kind is None:
            if not careers_url:
                raise ValidationException(
                    "Provide either 'provider_kind' + 'config' or a 'careers_url' for auto-detection."
                )
            detected = await self.detect_source(careers_url)
            resolved_kind = detected.provider_kind
            resolved_config = dict(detected.config)

        provider = self.registry.get(resolved_kind)
        try:
            validated_config = provider.config_model.model_validate(resolved_config)
        except ValidationError as exc:
            raise ValidationException(
                f"Invalid provider config for '{resolved_kind}': {exc}"
            ) from exc

        provider_key = provider.build_provider_key(validated_config)
        existing = await self.source_repo.get_by_provider_key(resolved_kind, provider_key)
        if existing is not None:
            raise DuplicateException("job source", f"{resolved_kind.value}:{provider_key}")

        resolved_company_id = company_id
        if resolved_company_id is not None:
            await self.company_service.get_company(resolved_company_id)
        else:
            suggested_company_name = (
                display_name.strip()
                if display_name and display_name.strip()
                else (detected.suggested_name if detected else provider_key)
            )
            company = await self.company_service.get_or_create_by_name(
                name=suggested_company_name,
                careers_url=careers_url,
            )
            resolved_company_id = company.id

        resolved_display_name = (
            display_name.strip()
            if display_name and display_name.strip()
            else f"{detected.suggested_name if detected else provider_key} ({resolved_kind.value})"
        )

        now = self.clock.now()
        source = JobSource(
            company_id=resolved_company_id,
            provider_kind=resolved_kind,
            provider_key=provider_key,
            display_name=resolved_display_name,
            careers_url=careers_url.strip() if careers_url else None,
            config=validated_config.model_dump(),
            enabled=enabled,
            scan_interval_minutes=interval,
            next_scan_at=now if enabled else None,
            created_at=now,
            updated_at=now,
        )
        created = await self.source_repo.create(source)
        await self.uow.commit()
        return created

    async def get_source(self, source_id: UUID) -> JobSource:
        source = await self.source_repo.get_by_id(source_id)
        if source is None:
            raise NotFoundException("job source", source_id)
        return source

    async def list_sources(
        self,
        params: PageParams,
        *,
        enabled: bool | None = None,
        provider_kind: ProviderKind | None = None,
        company_id: UUID | None = None,
    ) -> Page[JobSource]:
        items, total = await self.source_repo.list_sources(
            params=params,
            enabled=enabled,
            provider_kind=provider_kind,
            company_id=company_id,
        )
        return Page.create(items=items, total=total, params=params)

    async def update_source(
        self,
        source_id: UUID,
        *,
        display_name: str | None = None,
        careers_url: str | None = None,
        config: dict[str, Any] | None = None,
        company_id: UUID | None = None,
        enabled: bool | None = None,
        scan_interval_minutes: int | None = None,
        fields_set: set[str] | None = None,
    ) -> JobSource:
        source = await self.get_source(source_id)
        provided = fields_set if fields_set is not None else set()
        now = self.clock.now()

        if display_name is not None:
            source.display_name = display_name.strip()

        if "careers_url" in provided or careers_url is not None:
            source.careers_url = careers_url.strip() if careers_url else None

        if "company_id" in provided:
            if company_id is not None:
                await self.company_service.get_company(company_id)
            source.company_id = company_id

        if scan_interval_minutes is not None:
            if scan_interval_minutes < self.settings.scanner_min_interval_minutes:
                raise ValidationException(
                    f"scan_interval_minutes must be at least {self.settings.scanner_min_interval_minutes}."
                )
            source.scan_interval_minutes = scan_interval_minutes

        if config is not None:
            provider = self.registry.get(source.provider_kind)
            try:
                validated_config = provider.config_model.model_validate(config)
            except ValidationError as exc:
                raise ValidationException(
                    f"Invalid provider config for '{source.provider_kind}': {exc}"
                ) from exc
            new_key = provider.build_provider_key(validated_config)
            if new_key != source.provider_key:
                dup = await self.source_repo.get_by_provider_key(source.provider_kind, new_key)
                if dup is not None and dup.id != source.id:
                    raise DuplicateException(
                        "job source", f"{source.provider_kind.value}:{new_key}"
                    )
                source.provider_key = new_key
            source.config = validated_config.model_dump()

        if enabled is not None:
            was_disabled = not source.enabled
            source.enabled = enabled
            if enabled and was_disabled:
                source.consecutive_failures = 0
                source.last_error = None
                source.next_scan_at = now
            elif not enabled:
                source.next_scan_at = None

        updated = await self.source_repo.update(source)
        await self.uow.commit()
        return updated

    async def delete_source(self, source_id: UUID) -> None:
        deleted = await self.source_repo.delete(source_id)
        if not deleted:
            raise NotFoundException("job source", source_id)
        await self.uow.commit()

    async def trigger_scan(self, source_id: UUID) -> bool:
        await self.get_source(source_id)
        return await self.scan_queue.enqueue_scan(source_id)

    async def list_runs(self, source_id: UUID, params: PageParams) -> Page[ScanRun]:
        await self.get_source(source_id)
        items, total = await self.scan_run_repo.list_by_source(source_id=source_id, params=params)
        return Page.create(items=items, total=total, params=params)

    async def bulk_create_sources(
        self,
        *,
        urls: list[str],
        scan_interval_minutes: int | None = None,
        enabled: bool = True,
        enqueue_initial_scan: bool = True,
    ) -> BulkCreateSummary:
        interval = (
            scan_interval_minutes
            if scan_interval_minutes is not None
            else self.settings.scanner_default_interval_minutes
        )
        if interval < self.settings.scanner_min_interval_minutes:
            raise ValidationException(
                f"scan_interval_minutes must be at least {self.settings.scanner_min_interval_minutes}."
            )

        cleaned_urls = [u.strip() for u in urls if u and u.strip()]
        if not cleaned_urls:
            raise ValidationException("Provide at least one non-empty careers URL.")

        # Identify unique URLs for concurrent ATS detection while preserving input order
        seen_raw_urls: set[str] = set()
        unique_urls: list[str] = []
        is_input_dup: list[bool] = []
        for url in cleaned_urls:
            norm_key = url.rstrip("/").lower()
            if norm_key in seen_raw_urls:
                is_input_dup.append(True)
            else:
                seen_raw_urls.add(norm_key)
                unique_urls.append(url)
                is_input_dup.append(False)

        semaphore = asyncio.Semaphore(_BULK_DETECT_CONCURRENCY)

        async def _detect_one(target_url: str) -> tuple[DetectedSource | None, str | None]:
            async with semaphore:
                try:
                    detected = await detect_source_from_url(
                        target_url, self.http_client, registry=self.registry
                    )
                except ValidationException as exc:
                    return None, exc.message
                except Exception as exc:
                    logger.warning("Bulk ATS detection failed for %s: %s", target_url, exc)
                    return None, f"Failed to fetch or inspect URL: {exc}"
                if detected is None:
                    return (
                        None,
                        "Could not detect a supported ATS from this URL.",
                    )
                return detected, None

        detection_outcomes = await asyncio.gather(*(_detect_one(u) for u in unique_urls))
        detected_by_url: dict[str, tuple[DetectedSource | None, str | None]] = dict(
            zip(unique_urls, detection_outcomes, strict=True)
        )

        results: list[BulkCreateItemResult] = []
        created_count = 0
        duplicates_count = 0
        failed_count = 0
        scans_enqueued = 0

        for url, input_dup in zip(cleaned_urls, is_input_dup, strict=True):
            if input_dup:
                duplicates_count += 1
                results.append(
                    BulkCreateItemResult(
                        url=url,
                        status="duplicate",
                        error="Duplicate URL in import list.",
                    )
                )
                continue

            detected, detect_error = detected_by_url[url]
            if detected is None:
                failed_count += 1
                results.append(
                    BulkCreateItemResult(
                        url=url,
                        status="failed",
                        error=detect_error or "Unsupported ATS URL.",
                    )
                )
                continue

            try:
                created = await self.create_source(
                    provider_kind=detected.provider_kind,
                    config=dict(detected.config),
                    careers_url=url,
                    display_name=detected.suggested_name,
                    enabled=enabled,
                    scan_interval_minutes=interval,
                )
            except DuplicateException:
                existing = await self.source_repo.get_by_provider_key(
                    detected.provider_kind, detected.provider_key
                )
                duplicates_count += 1
                results.append(
                    BulkCreateItemResult(
                        url=url,
                        status="duplicate",
                        provider_kind=detected.provider_kind,
                        provider_key=detected.provider_key,
                        display_name=existing.display_name if existing else detected.suggested_name,
                        source_id=existing.id if existing else None,
                        error="Source already exists.",
                    )
                )
                continue
            except ValidationException as exc:
                await self.uow.rollback()
                failed_count += 1
                results.append(
                    BulkCreateItemResult(
                        url=url,
                        status="failed",
                        provider_kind=detected.provider_kind,
                        provider_key=detected.provider_key,
                        error=exc.message,
                    )
                )
                continue
            except Exception as exc:
                await self.uow.rollback()
                logger.exception("Bulk source creation failed for %s", url)
                failed_count += 1
                results.append(
                    BulkCreateItemResult(
                        url=url,
                        status="failed",
                        provider_kind=detected.provider_kind,
                        provider_key=detected.provider_key,
                        error=str(exc),
                    )
                )
                continue

            scan_enqueued = False
            if enqueue_initial_scan and created.enabled:
                try:
                    scan_enqueued = await self.scan_queue.enqueue_scan(created.id)
                    if scan_enqueued:
                        scans_enqueued += 1
                except Exception:
                    logger.exception(
                        "Failed to enqueue initial scan for bulk source %s", created.id
                    )

            created_count += 1
            results.append(
                BulkCreateItemResult(
                    url=url,
                    status="created",
                    provider_kind=created.provider_kind,
                    provider_key=created.provider_key,
                    display_name=created.display_name,
                    source_id=created.id,
                    scan_enqueued=scan_enqueued,
                )
            )

        return BulkCreateSummary(
            total=len(cleaned_urls),
            created=created_count,
            duplicates=duplicates_count,
            failed=failed_count,
            scans_enqueued=scans_enqueued,
            results=results,
        )

    async def update_all_schedules(
        self,
        *,
        scan_interval_minutes: int,
        only_enabled: bool = False,
    ) -> int:
        if scan_interval_minutes < self.settings.scanner_min_interval_minutes:
            raise ValidationException(
                f"scan_interval_minutes must be at least {self.settings.scanner_min_interval_minutes}."
            )
        now = self.clock.now()
        updated = await self.source_repo.update_scan_interval_all(
            scan_interval_minutes=scan_interval_minutes,
            now=now,
            only_enabled=only_enabled,
        )
        await self.uow.commit()
        return updated

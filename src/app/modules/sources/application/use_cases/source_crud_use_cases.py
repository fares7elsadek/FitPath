from typing import Any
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

    async def detect_source(self, url: str) -> DetectedSource:
        detected = await detect_source_from_url(url, self.http_client)
        if detected is None:
            raise ValidationException(
                "Could not detect a supported ATS (Greenhouse, Lever, Ashby, Workable, "
                "Recruitee, Teamtailor, SmartRecruiters, Personio) from this URL."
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

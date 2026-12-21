from datetime import timedelta
import logging
from uuid import UUID

from pydantic import ValidationError

from app.config import Settings
from app.modules.sources.domain.entities.posting_dto import (
    NormalizedPosting,
    RawPosting,
)
from app.modules.sources.domain.entities.source_entity import ScanRun, ScanStatus
from app.modules.sources.domain.providers.base import ProviderContext
from app.modules.sources.domain.providers.registry import (
    ProviderRegistry,
    default_provider_registry,
)
from app.modules.sources.domain.repository.scan_run_repository import ScanRunRepository
from app.modules.sources.domain.repository.source_repository import JobSourceRepository
from app.modules.sources.domain.services.backoff import (
    compute_failure_schedule,
    is_anomalous_drop,
)
from app.modules.sources.domain.services.sink import (
    NoopStatsSink,
    PostingIngestionSink,
)
from app.shared.domain.clock import Clock, SystemClock
from app.shared.domain.uow import UnitOfWork
from app.shared.infrastructure.http_client import OutboundHttpClient

logger = logging.getLogger(__name__)


class ScanSourceUseCase:
    def __init__(
        self,
        *,
        source_repo: JobSourceRepository,
        scan_run_repo: ScanRunRepository,
        http_client: OutboundHttpClient,
        uow: UnitOfWork,
        settings: Settings,
        registry: ProviderRegistry | None = None,
        sink: PostingIngestionSink | None = None,
        clock: Clock | None = None,
    ) -> None:
        self.source_repo = source_repo
        self.scan_run_repo = scan_run_repo
        self.http_client = http_client
        self.uow = uow
        self.settings = settings
        self.registry = registry or default_provider_registry
        self.sink: PostingIngestionSink = sink or NoopStatsSink()
        self.clock: Clock = clock or SystemClock()

    async def execute(self, source_id: UUID, *, force: bool = False) -> ScanRun | None:
        source = await self.source_repo.get_by_id(source_id)
        if source is None:
            logger.warning("scan_source skipped: source %s not found.", source_id)
            return None

        if not force and not source.enabled:
            logger.info("scan_source skipped: source %s is disabled.", source_id)
            return None

        started_at = self.clock.now()
        run = await self.scan_run_repo.create(
            ScanRun(
                source_id=source.id,
                started_at=started_at,
                status=ScanStatus.RUNNING,
            )
        )
        source.last_scan_started_at = started_at
        await self.source_repo.update(source)
        await self.uow.commit()

        ctx = ProviderContext(
            http_client=self.http_client,
            provider_state=dict(source.provider_state),
        )

        try:
            provider = self.registry.get(source.provider_kind)
            try:
                validated_config = provider.config_model.model_validate(source.config)
            except ValidationError as exc:
                raise ValueError(f"Invalid source config: {exc}") from exc

            collected: list[tuple[RawPosting, NormalizedPosting]] = []
            async for raw in provider.list_postings(validated_config, ctx):
                normalized = provider.normalize(raw)
                collected.append((raw, normalized))

            finished_at = self.clock.now()
            seen_count = len(collected)

            if is_anomalous_drop(
                seen_count=seen_count,
                previous_count=source.last_posting_count,
                min_previous_count=self.settings.scanner_anomaly_min_previous_count,
                drop_ratio=self.settings.scanner_anomaly_drop_ratio,
            ):
                logger.warning(
                    "Anomalous posting drop for source=%s (%s): seen=%d vs previous=%s; skipping ingestion.",
                    source.id,
                    source.display_name,
                    seen_count,
                    source.last_posting_count,
                )
                run.finished_at = finished_at
                run.status = ScanStatus.ANOMALOUS
                run.is_complete = False
                run.postings_seen = seen_count
                run.http_requests = ctx.http_requests
                run.error_type = "AnomalousDrop"
                run.error_detail = (
                    f"Posting count dropped from {source.last_posting_count} to {seen_count}."
                )

                source.next_scan_at = finished_at + timedelta(minutes=source.scan_interval_minutes)
                source.last_error_at = finished_at
                source.last_error = run.error_detail
                await self.scan_run_repo.update(run)
                await self.source_repo.update(source)
                await self.uow.commit()
                return run

            summary = await self.sink.ingest(source, collected, is_complete=True)

            run.finished_at = finished_at
            run.status = ScanStatus.SUCCEEDED
            run.is_complete = True
            run.postings_seen = summary.seen
            run.postings_new = summary.new
            run.postings_updated = summary.updated
            run.postings_closed = summary.closed
            run.http_requests = ctx.http_requests

            source.last_success_at = finished_at
            source.last_error = None
            source.consecutive_failures = 0
            source.last_posting_count = seen_count
            source.provider_state = ctx.provider_state
            source.next_scan_at = finished_at + timedelta(minutes=source.scan_interval_minutes)

            await self.scan_run_repo.update(run)
            await self.source_repo.update(source)
            await self.uow.commit()
            return run

        except Exception as exc:
            finished_at = self.clock.now()
            error_detail = str(exc)[:2000]
            logger.exception(
                "Scan failed for source=%s (%s): %s",
                source.id,
                source.display_name,
                error_detail,
            )

            schedule = compute_failure_schedule(
                previous_failures=source.consecutive_failures,
                scan_interval_minutes=source.scan_interval_minutes,
                now=finished_at,
                max_consecutive_failures=self.settings.scanner_max_consecutive_failures,
                max_backoff_minutes=self.settings.scanner_max_backoff_minutes,
            )

            run.finished_at = finished_at
            run.status = ScanStatus.FAILED
            run.is_complete = False
            run.http_requests = ctx.http_requests
            run.error_type = type(exc).__name__
            run.error_detail = error_detail

            source.consecutive_failures = schedule.consecutive_failures
            source.last_error_at = finished_at
            source.last_error = error_detail
            source.next_scan_at = schedule.next_scan_at
            if schedule.auto_paused:
                source.enabled = False
                logger.error(
                    "Auto-paused source=%s (%s) after %d consecutive failures.",
                    source.id,
                    source.display_name,
                    schedule.consecutive_failures,
                )

            await self.scan_run_repo.update(run)
            await self.source_repo.update(source)
            await self.uow.commit()
            return run

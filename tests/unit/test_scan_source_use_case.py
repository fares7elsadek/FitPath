from datetime import datetime, timedelta
from uuid import UUID

import httpx
import respx

from app.config import Settings
from app.modules.sources.application.use_cases.dispatch_due_sources_use_case import (
    DispatchDueSourcesUseCase,
)
from app.modules.sources.application.use_cases.scan_source_use_case import (
    ScanSourceUseCase,
)
from app.modules.sources.domain.entities.source_entity import (
    JobSource,
    ProviderKind,
    ScanRun,
    ScanStatus,
)
import app.modules.sources.infrastructure.providers  # noqa: F401
from app.shared.domain.exceptions import NotFoundException
from app.shared.domain.pagination import PageParams
from app.shared.infrastructure.http_client import OutboundHttpClient
from tests.conftest import FakeClock, FakeUnitOfWork


class FakeJobSourceRepository:
    def __init__(self, sources: list[JobSource] | None = None) -> None:
        self._sources: dict[UUID, JobSource] = {
            s.id: s.model_copy(deep=True) for s in (sources or [])
        }

    async def create(self, source: JobSource) -> JobSource:
        stored = source.model_copy(deep=True)
        self._sources[stored.id] = stored
        return stored.model_copy(deep=True)

    async def get_by_id(self, source_id: UUID) -> JobSource | None:
        s = self._sources.get(source_id)
        return s.model_copy(deep=True) if s is not None else None

    async def get_by_provider_key(
        self,
        provider_kind: ProviderKind,
        provider_key: str,
    ) -> JobSource | None:
        for s in self._sources.values():
            if s.provider_kind == provider_kind and s.provider_key == provider_key:
                return s.model_copy(deep=True)
        return None

    async def list_sources(
        self,
        params: PageParams,
        *,
        enabled: bool | None = None,
        provider_kind: ProviderKind | None = None,
        company_id: UUID | None = None,
    ) -> tuple[list[JobSource], int]:
        items = list(self._sources.values())
        if enabled is not None:
            items = [s for s in items if s.enabled == enabled]
        if provider_kind is not None:
            items = [s for s in items if s.provider_kind == provider_kind]
        if company_id is not None:
            items = [s for s in items if s.company_id == company_id]
        total = len(items)
        sliced = [
            s.model_copy(deep=True) for s in items[params.offset : params.offset + params.limit]
        ]
        return sliced, total

    async def update(self, source: JobSource) -> JobSource:
        if source.id not in self._sources:
            raise NotFoundException("job source", source.id)
        stored = source.model_copy(deep=True)
        self._sources[stored.id] = stored
        return stored.model_copy(deep=True)

    async def delete(self, source_id: UUID) -> bool:
        return self._sources.pop(source_id, None) is not None

    async def claim_due_sources(self, now: datetime, limit: int = 50) -> list[JobSource]:
        due = [
            s.model_copy(deep=True)
            for s in self._sources.values()
            if s.enabled and (s.next_scan_at is None or s.next_scan_at <= now)
        ]
        return due[:limit]

    async def update_scan_interval_all(
        self,
        *,
        scan_interval_minutes: int,
        now: datetime,
        only_enabled: bool = False,
    ) -> int:
        updated = 0
        for s in self._sources.values():
            if only_enabled and not s.enabled:
                continue
            s.scan_interval_minutes = scan_interval_minutes
            s.updated_at = now
            if s.enabled:
                s.next_scan_at = (
                    now
                    if s.last_scan_started_at is None
                    else now + timedelta(minutes=scan_interval_minutes)
                )
            else:
                s.next_scan_at = None
            updated += 1
        return updated


class FakeScanRunRepository:
    def __init__(self) -> None:
        self._runs: dict[UUID, ScanRun] = {}

    async def create(self, run: ScanRun) -> ScanRun:
        stored = run.model_copy(deep=True)
        self._runs[stored.id] = stored
        return stored.model_copy(deep=True)

    async def update(self, run: ScanRun) -> ScanRun:
        if run.id not in self._runs:
            raise NotFoundException("scan run", run.id)
        stored = run.model_copy(deep=True)
        self._runs[stored.id] = stored
        return stored.model_copy(deep=True)

    async def get_by_id(self, run_id: UUID) -> ScanRun | None:
        r = self._runs.get(run_id)
        return r.model_copy(deep=True) if r is not None else None

    async def list_by_source(
        self,
        source_id: UUID,
        params: PageParams,
    ) -> tuple[list[ScanRun], int]:
        items = [r.model_copy(deep=True) for r in self._runs.values() if r.source_id == source_id]
        items.sort(key=lambda r: r.started_at, reverse=True)
        return items[params.offset : params.offset + params.limit], len(items)


class FakeScanQueue:
    def __init__(self) -> None:
        self.queued: set[UUID] = set()
        self.enqueued_order: list[UUID] = []

    async def enqueue_scan(self, source_id: UUID) -> bool:
        if source_id in self.queued:
            return False
        self.queued.add(source_id)
        self.enqueued_order.append(source_id)
        return True


@respx.mock
async def test_scan_source_success_and_anomalous_drop(
    test_settings: Settings,
    fake_clock: FakeClock,
    fake_uow: FakeUnitOfWork,
) -> None:
    source = JobSource(
        provider_kind=ProviderKind.GREENHOUSE,
        provider_key="acme",
        display_name="Acme (greenhouse)",
        config={"board_token": "acme"},
        scan_interval_minutes=60,
        last_posting_count=20,
    )
    source_repo = FakeJobSourceRepository([source])
    run_repo = FakeScanRunRepository()
    http_client = OutboundHttpClient(max_retries=0)

    # First scan: returns 0 postings when previous was 20 -> ANOMALOUS
    respx.get("https://boards-api.greenhouse.io/v1/boards/acme/jobs").mock(
        return_value=httpx.Response(200, json={"jobs": []})
    )
    uc = ScanSourceUseCase(
        source_repo=source_repo,
        scan_run_repo=run_repo,
        http_client=http_client,
        uow=fake_uow,
        settings=test_settings,
        clock=fake_clock,
    )
    try:
        run_anom = await uc.execute(source.id)
        assert run_anom is not None
        assert run_anom.status == ScanStatus.ANOMALOUS
        assert run_anom.is_complete is False

        # Previous baseline must NOT be overwritten on anomaly
        after_anom = await source_repo.get_by_id(source.id)
        assert after_anom is not None
        assert after_anom.last_posting_count == 20

        # Second scan: returns 15 postings -> SUCCEEDED
        jobs_payload = [
            {
                "id": i,
                "title": f"Engineer {i}",
                "absolute_url": f"https://boards.greenhouse.io/acme/jobs/{i}",
            }
            for i in range(15)
        ]
        respx.get("https://boards-api.greenhouse.io/v1/boards/acme/jobs").mock(
            return_value=httpx.Response(200, json={"jobs": jobs_payload})
        )
        run_ok = await uc.execute(source.id)
        assert run_ok is not None
        assert run_ok.status == ScanStatus.SUCCEEDED
        assert run_ok.is_complete is True
        assert run_ok.postings_seen == 15
        assert run_ok.http_requests == 1

        after_ok = await source_repo.get_by_id(source.id)
        assert after_ok is not None
        assert after_ok.last_posting_count == 15
        assert after_ok.consecutive_failures == 0
        assert after_ok.next_scan_at == fake_clock.now() + timedelta(minutes=60)
    finally:
        await http_client.aclose()


@respx.mock
async def test_scan_source_failure_backoff_and_auto_pause(
    test_settings: Settings,
    fake_clock: FakeClock,
    fake_uow: FakeUnitOfWork,
) -> None:
    source = JobSource(
        provider_kind=ProviderKind.GREENHOUSE,
        provider_key="down",
        display_name="Down Corp",
        config={"board_token": "down"},
        scan_interval_minutes=60,
        consecutive_failures=test_settings.scanner_max_consecutive_failures - 1,
    )
    source_repo = FakeJobSourceRepository([source])
    run_repo = FakeScanRunRepository()
    http_client = OutboundHttpClient(max_retries=0)

    respx.get("https://boards-api.greenhouse.io/v1/boards/down/jobs").mock(
        return_value=httpx.Response(503, text="Unavailable")
    )
    uc = ScanSourceUseCase(
        source_repo=source_repo,
        scan_run_repo=run_repo,
        http_client=http_client,
        uow=fake_uow,
        settings=test_settings,
        clock=fake_clock,
    )
    try:
        run = await uc.execute(source.id)
        assert run is not None
        assert run.status == ScanStatus.FAILED
        assert run.error_type == "ProviderHttpError"

        paused = await source_repo.get_by_id(source.id)
        assert paused is not None
        assert paused.enabled is False
        assert paused.consecutive_failures == test_settings.scanner_max_consecutive_failures
        assert paused.next_scan_at is None

        # Subsequent non-forced scan on disabled source is a no-op
        assert await uc.execute(source.id) is None
    finally:
        await http_client.aclose()


async def test_dispatch_due_sources_enqueues_only_due_enabled_sources(
    fake_clock: FakeClock,
    fake_uow: FakeUnitOfWork,
) -> None:
    now = fake_clock.now()
    due = JobSource(
        provider_kind=ProviderKind.GREENHOUSE,
        provider_key="due",
        display_name="Due",
        config={"board_token": "due"},
        next_scan_at=now - timedelta(minutes=1),
        enabled=True,
    )
    future = JobSource(
        provider_kind=ProviderKind.GREENHOUSE,
        provider_key="future",
        display_name="Future",
        config={"board_token": "future"},
        next_scan_at=now + timedelta(hours=2),
        enabled=True,
    )
    disabled = JobSource(
        provider_kind=ProviderKind.GREENHOUSE,
        provider_key="disabled",
        display_name="Disabled",
        config={"board_token": "disabled"},
        next_scan_at=None,
        enabled=False,
    )

    source_repo = FakeJobSourceRepository([due, future, disabled])
    queue = FakeScanQueue()
    dispatcher = DispatchDueSourcesUseCase(
        source_repo=source_repo,
        scan_queue=queue,
        uow=fake_uow,
        clock=fake_clock,
    )

    enqueued = await dispatcher.execute()
    assert enqueued == [due.id]
    assert queue.enqueued_order == [due.id]

    # Running a second tick immediately does not re-dispatch because next_scan_at advanced
    assert await dispatcher.execute() == []

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.sources.domain.entities.source_entity import (
    JobSource,
    ProviderKind,
    ScanRun,
    ScanStatus,
)
from app.modules.sources.infrastructure.repositories.sqlalchemy_scan_run_repository import (
    SqlAlchemyScanRunRepository,
)
from app.modules.sources.infrastructure.repositories.sqlalchemy_source_repository import (
    SqlAlchemyJobSourceRepository,
)
from app.shared.domain.pagination import PageParams

pytestmark = pytest.mark.integration


async def test_sources_claim_due_and_scan_runs_history(
    db_session: AsyncSession,
) -> None:
    source_repo = SqlAlchemyJobSourceRepository(db_session)
    run_repo = SqlAlchemyScanRunRepository(db_session)
    now = datetime(2026, 12, 21, 12, 0, 0, tzinfo=UTC)

    s_null = await source_repo.create(
        JobSource(
            provider_kind=ProviderKind.GREENHOUSE,
            provider_key="stripe",
            display_name="Stripe",
            config={"board_token": "stripe"},
            enabled=True,
            next_scan_at=None,
        )
    )
    s_due = await source_repo.create(
        JobSource(
            provider_kind=ProviderKind.LEVER,
            provider_key="figma",
            display_name="Figma",
            config={"site": "figma", "region": "us"},
            enabled=True,
            next_scan_at=now - timedelta(minutes=5),
        )
    )
    await source_repo.create(
        JobSource(
            provider_kind=ProviderKind.ASHBY,
            provider_key="linear",
            display_name="Linear",
            config={"board_name": "linear"},
            enabled=True,
            next_scan_at=now + timedelta(hours=3),
        )
    )
    await source_repo.create(
        JobSource(
            provider_kind=ProviderKind.GREENHOUSE,
            provider_key="disabled_co",
            display_name="Disabled",
            config={"board_token": "disabled_co"},
            enabled=False,
            next_scan_at=None,
        )
    )

    claimed = await source_repo.claim_due_sources(now=now, limit=10)
    assert [s.id for s in claimed] == [s_null.id, s_due.id]

    # Scan runs ordered newest first
    r1 = await run_repo.create(
        ScanRun(
            source_id=s_null.id,
            started_at=now - timedelta(hours=2),
            status=ScanStatus.SUCCEEDED,
            is_complete=True,
            postings_seen=12,
        )
    )
    r2 = await run_repo.create(
        ScanRun(
            source_id=s_null.id,
            started_at=now - timedelta(hours=1),
            status=ScanStatus.FAILED,
            error_type="ProviderHttpError",
        )
    )
    runs, total = await run_repo.list_by_source(s_null.id, PageParams(page=1, size=10))
    assert total == 2
    assert [r.id for r in runs] == [r2.id, r1.id]

    # Deleting source cascades scan runs
    assert await source_repo.delete(s_null.id) is True
    assert await run_repo.get_by_id(r1.id) is None


async def test_sources_unique_provider_key_constraint(db_session: AsyncSession) -> None:
    repo = SqlAlchemyJobSourceRepository(db_session)
    await repo.create(
        JobSource(
            provider_kind=ProviderKind.GREENHOUSE,
            provider_key="unique_board",
            display_name="Board 1",
            config={"board_token": "unique_board"},
        )
    )
    with pytest.raises(IntegrityError):
        await repo.create(
            JobSource(
                provider_kind=ProviderKind.GREENHOUSE,
                provider_key="unique_board",
                display_name="Board 2",
                config={"board_token": "unique_board"},
            )
        )

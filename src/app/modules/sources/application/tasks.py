from uuid import UUID

import procrastinate

from app.modules.sources.application.use_cases.dispatch_due_sources_use_case import (
    DispatchDueSourcesUseCase,
)
from app.modules.sources.application.use_cases.scan_source_use_case import (
    ScanSourceUseCase,
)

# Ensure all built-in providers are registered when tasks run
import app.modules.sources.infrastructure.providers  # noqa: F401
from app.modules.sources.infrastructure.queue import ProcrastinateScanQueue
from app.modules.sources.infrastructure.repositories.sqlalchemy_scan_run_repository import (
    SqlAlchemyScanRunRepository,
)
from app.modules.sources.infrastructure.repositories.sqlalchemy_source_repository import (
    SqlAlchemyJobSourceRepository,
)
from app.shared.infrastructure.uow import SqlAlchemyUnitOfWork
from app.shared.infrastructure.worker import get_worker_runtime


def build_sources_blueprint() -> procrastinate.Blueprint:
    blueprint = procrastinate.Blueprint()

    @blueprint.task(
        name="scan_source",
        queue="sources",
        retry=procrastinate.RetryStrategy(max_attempts=2, exponential_wait=30),
    )
    async def scan_source_task(source_id: str, force: bool = False) -> None:
        runtime = get_worker_runtime()
        parsed_id = UUID(source_id)

        async with runtime.sessionmaker() as session:
            usecase = ScanSourceUseCase(
                source_repo=SqlAlchemyJobSourceRepository(session=session),
                scan_run_repo=SqlAlchemyScanRunRepository(session=session),
                http_client=runtime.http_client,
                uow=SqlAlchemyUnitOfWork(session=session),
                settings=runtime.settings,
                clock=runtime.clock,
            )
            await usecase.execute(parsed_id, force=force)

    @blueprint.periodic(cron="*/15 * * * *", queue="scheduler")
    @blueprint.task(name="dispatch_due_sources", queue="scheduler")
    async def dispatch_due_sources_task(timestamp: int) -> None:
        _ = timestamp
        runtime = get_worker_runtime()
        queue = ProcrastinateScanQueue(runtime.procrastinate_app)

        async with runtime.sessionmaker() as session:
            usecase = DispatchDueSourcesUseCase(
                source_repo=SqlAlchemyJobSourceRepository(session=session),
                scan_queue=queue,
                uow=SqlAlchemyUnitOfWork(session=session),
                clock=runtime.clock,
            )
            await usecase.execute()

    return blueprint

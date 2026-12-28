import logging
from uuid import UUID

import procrastinate
from sqlalchemy import select

from app.modules.applications.infrastructure.repositories.sqlalchemy_application_repository import (
    SqlAlchemyApplicationRepository,
)
from app.modules.auth.infrastructure.models.user_model import UserModel
from app.modules.filtering.application.use_cases.filter_use_cases import FilterService
from app.modules.filtering.infrastructure.llms.GeminiProvider import build_llm_provider
from app.modules.filtering.infrastructure.queue import ProcrastinateFilteringQueue
from app.modules.filtering.infrastructure.repositories.sqlalchemy_filter_repository import (
    SqlAlchemyFilterRepository,
)
from app.modules.jobs.infrastructure.repositories.sqlalchemy_job_repository import (
    SqlAlchemyJobRepository,
)
from app.shared.infrastructure.encryption import SecretEncryptionService
from app.shared.infrastructure.uow import SqlAlchemyUnitOfWork
from app.shared.infrastructure.worker import get_worker_runtime

logger = logging.getLogger(__name__)


def build_filtering_blueprint() -> procrastinate.Blueprint:
    blueprint = procrastinate.Blueprint()

    @blueprint.task(
        name="evaluate_jobs",
        queue="filtering",
        retry=procrastinate.RetryStrategy(max_attempts=2, exponential_wait=15),
    )
    async def evaluate_jobs_task(job_ids: list[str]) -> None:
        runtime = get_worker_runtime()
        parsed_ids = [UUID(jid) for jid in job_ids]
        if not parsed_ids:
            return

        async with runtime.sessionmaker() as session:
            filter_repo = SqlAlchemyFilterRepository(session=session)
            job_repo = SqlAlchemyJobRepository(session=session)
            uow = SqlAlchemyUnitOfWork(session=session)
            service = FilterService(
                filter_repo=filter_repo,
                job_repo=job_repo,
                uow=uow,
                filtering_queue=ProcrastinateFilteringQueue(runtime.procrastinate_app),
                clock=runtime.clock,
            )

            profiles = await filter_repo.list_all_profiles()
            if not profiles:
                # Bootstrap default profile for active users on first ingestion
                user_ids = list(
                    (
                        await session.execute(
                            select(UserModel.id).where(UserModel.is_active.is_(True))
                        )
                    )
                    .scalars()
                    .all()
                )
                for uid in user_ids:
                    profiles.append(await filter_repo.get_or_create_profile(uid))
                await uow.commit()

            for profile in profiles:
                count = await service.evaluate_jobs_for_profile(profile, parsed_ids)
                logger.info(
                    "Evaluated %d jobs for user=%s (profile_v=%d).",
                    count,
                    profile.user_id,
                    profile.version,
                )

    @blueprint.task(
        name="reevaluate_all",
        queue="filtering",
        retry=procrastinate.RetryStrategy(max_attempts=2, exponential_wait=30),
    )
    async def reevaluate_all_task(user_id: str) -> None:
        runtime = get_worker_runtime()
        parsed_uid = UUID(user_id)

        async with runtime.sessionmaker() as session:
            service = FilterService(
                filter_repo=SqlAlchemyFilterRepository(session=session),
                job_repo=SqlAlchemyJobRepository(session=session),
                uow=SqlAlchemyUnitOfWork(session=session),
                filtering_queue=ProcrastinateFilteringQueue(runtime.procrastinate_app),
                clock=runtime.clock,
            )
            count = await service.reevaluate_all_for_user(
                parsed_uid,
                batch_size=runtime.settings.filtering_reevaluate_batch_size,
            )
            logger.info("Re-evaluated %d open jobs for user=%s.", count, parsed_uid)

    @blueprint.periodic(cron="*/10 * * * *", queue="filtering")
    @blueprint.task(name="sweep_stale", queue="filtering")
    async def sweep_stale_task(timestamp: int) -> None:
        _ = timestamp
        runtime = get_worker_runtime()

        async with runtime.sessionmaker() as session:
            filter_repo = SqlAlchemyFilterRepository(session=session)
            job_repo = SqlAlchemyJobRepository(session=session)
            uow = SqlAlchemyUnitOfWork(session=session)

            # Ensure active users have a filter profile so jobs ingested before settings visit get evaluated
            profiles = await filter_repo.list_all_profiles()
            if not profiles:
                user_ids = list(
                    (
                        await session.execute(
                            select(UserModel.id).where(UserModel.is_active.is_(True))
                        )
                    )
                    .scalars()
                    .all()
                )
                for uid in user_ids:
                    await filter_repo.get_or_create_profile(uid)
                await uow.commit()

            service = FilterService(
                filter_repo=filter_repo,
                job_repo=job_repo,
                uow=uow,
                filtering_queue=ProcrastinateFilteringQueue(runtime.procrastinate_app),
                clock=runtime.clock,
            )
            count = await service.sweep_stale_evaluations(
                batch_size=runtime.settings.filtering_reevaluate_batch_size,
            )
            if count > 0:
                logger.info("Sweeper evaluated %d stale open jobs.", count)

    @blueprint.task(
        name="evaluate_ai_pending",
        queue="ai_filtering",
        retry=procrastinate.RetryStrategy(max_attempts=2, exponential_wait=60),
    )
    async def evaluate_ai_pending_task(user_id: str) -> None:
        runtime = get_worker_runtime()
        provider = build_llm_provider(runtime.settings)
        encryption_service = SecretEncryptionService(runtime.settings.encryption_key)

        parsed_uid = UUID(user_id)
        async with runtime.sessionmaker() as session:
            service = FilterService(
                filter_repo=SqlAlchemyFilterRepository(session=session),
                job_repo=SqlAlchemyJobRepository(session=session),
                uow=SqlAlchemyUnitOfWork(session=session),
                filtering_queue=ProcrastinateFilteringQueue(runtime.procrastinate_app),
                clock=runtime.clock,
                llm_provider=provider,
                settings=runtime.settings,
                app_repo=SqlAlchemyApplicationRepository(session=session),
                encryption_service=encryption_service,
            )
            summary = await service.evaluate_ai_pending_for_user(parsed_uid)
            logger.info(
                "Fitpathy evaluated %d jobs (approved=%d, rejected=%d, batches=%d, remaining=%d, rate_limited=%s, daily_cap=%s) for user=%s.",
                summary.evaluated_jobs,
                summary.approved_jobs,
                summary.rejected_jobs,
                summary.batches_sent,
                summary.remaining_pending,
                summary.rate_limited,
                summary.daily_limit_reached,
                parsed_uid,
            )
            # Automatically continue draining the queue in rate-limited chunks until finished,
            # unless rate-limited, daily quota reached, or no progress was made.
            if (
                summary.evaluated_jobs > 0
                and summary.remaining_pending > 0
                and not summary.rate_limited
                and not summary.daily_limit_reached
            ):
                continued = await service.enqueue_ai_evaluate_pending(parsed_uid)
                if continued:
                    logger.info(
                        "Fitpathy queued continuation run for %d remaining pending job(s) (user=%s).",
                        summary.remaining_pending,
                        parsed_uid,
                    )

    @blueprint.periodic(cron="*/15 * * * *", queue="ai_filtering")
    @blueprint.task(
        name="sweep_ai_evaluations",
        queue="ai_filtering",
        queueing_lock="fitpathy-ai-sweep",
    )
    async def sweep_ai_evaluations_task(timestamp: int) -> None:
        _ = timestamp
        runtime = get_worker_runtime()
        provider = build_llm_provider(runtime.settings)
        encryption_service = SecretEncryptionService(runtime.settings.encryption_key)

        async with runtime.sessionmaker() as session:
            filter_repo = SqlAlchemyFilterRepository(session=session)
            profiles = await filter_repo.list_all_profiles()
            if not profiles:
                return

            service = FilterService(
                filter_repo=filter_repo,
                job_repo=SqlAlchemyJobRepository(session=session),
                uow=SqlAlchemyUnitOfWork(session=session),
                filtering_queue=ProcrastinateFilteringQueue(runtime.procrastinate_app),
                clock=runtime.clock,
                llm_provider=provider,
                settings=runtime.settings,
                app_repo=SqlAlchemyApplicationRepository(session=session),
                encryption_service=encryption_service,
            )
            for profile in profiles:
                summary = await service.evaluate_ai_pending_for_user(profile.user_id)
                if summary.evaluated_jobs > 0 or summary.rate_limited or summary.daily_limit_reached:
                    logger.info(
                        "Fitpathy periodic sweep user=%s: evaluated=%d approved=%d rejected=%d batches=%d rate_limited=%s daily_cap=%s.",
                        profile.user_id,
                        summary.evaluated_jobs,
                        summary.approved_jobs,
                        summary.rejected_jobs,
                        summary.batches_sent,
                        summary.rate_limited,
                        summary.daily_limit_reached,
                    )

    return blueprint

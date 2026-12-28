import argparse
import asyncio
from datetime import UTC, datetime
import logging
import sys
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.config import Settings, get_settings
from app.modules.applications.infrastructure.repositories.sqlalchemy_application_repository import (
    SqlAlchemyApplicationRepository,
)
from app.modules.auth.application.helpers.hash_service import HashService
from app.modules.auth.domain.entities.user_entity import User
from app.modules.auth.infrastructure.repositories.sqlalchemy_refreshtoken_repository import (
    SqlAlchemyRefreshTokenRepository,
)
from app.modules.auth.infrastructure.repositories.sqlalchemy_user_repository import (
    SqlAlchemyUserRepository,
)
from app.modules.filtering.application.use_cases.filter_use_cases import FilterService
from app.modules.filtering.domain.rules.base import JobView
from app.modules.filtering.domain.rules.engine import evaluate_job
from app.modules.filtering.infrastructure.llms.GeminiProvider import build_llm_provider
from app.modules.filtering.infrastructure.repositories.sqlalchemy_filter_repository import (
    SqlAlchemyFilterRepository,
)
from app.modules.jobs.application.ingestion_sink import JobIngestionSink
from app.modules.jobs.infrastructure.repositories.sqlalchemy_job_repository import (
    SqlAlchemyJobRepository,
)
from app.modules.sources.application.use_cases.scan_source_use_case import (
    ScanSourceUseCase,
)
import app.modules.sources.infrastructure.providers  # noqa: F401
from app.modules.sources.infrastructure.repositories.sqlalchemy_scan_run_repository import (
    SqlAlchemyScanRunRepository,
)
from app.modules.sources.infrastructure.repositories.sqlalchemy_source_repository import (
    SqlAlchemyJobSourceRepository,
)
from app.shared.domain.clock import SystemClock
from app.shared.infrastructure.encryption import SecretEncryptionService
from app.shared.infrastructure.logging import configure_logging
from app.shared.infrastructure.uow import SqlAlchemyUnitOfWork
from app.shared.infrastructure.worker import (
    WorkerRuntime,
    configure_windows_event_loop,
    create_outbound_http_client,
    create_procrastinate_app,
    set_worker_runtime,
)

logger = logging.getLogger(__name__)


async def seed_user_in_session(
    session: AsyncSession,
    settings: Settings,
    reset_password: bool = False,
) -> str:
    """Create the predefined account if missing; optionally reset its password.

    Returns one of: 'created', 'unchanged', 'password_reset'.
    """
    if settings.seed_user_email is None or settings.seed_user_password is None:
        raise ValueError(
            "SEED_USER_EMAIL and SEED_USER_PASSWORD must be configured to seed a user."
        )

    email = str(settings.seed_user_email).strip().lower()
    raw_password = settings.seed_user_password.get_secret_value()

    user_repo = SqlAlchemyUserRepository(session=session)
    token_repo = SqlAlchemyRefreshTokenRepository(session=session)
    hash_service = HashService()

    existing = await user_repo.get_user_by_email(email)
    now = datetime.now(UTC)

    if existing is None:
        user = User(
            firstname=settings.seed_user_firstname,
            lastname=settings.seed_user_lastname,
            email=email,
            username=settings.seed_user_username,
            password_hash=hash_service.get_text_hash(raw_password),
            is_active=True,
            created_at=now,
            updated_at=now,
        )
        await user_repo.create(user)
        await session.commit()
        logger.info("Seeded user account for %s.", email)
        return "created"

    if not reset_password:
        logger.info("Seed user %s already exists; leaving unchanged.", email)
        return "unchanged"

    new_hash = hash_service.get_text_hash(raw_password)
    await user_repo.update_password(
        user_id=existing.id,
        password_hash=new_hash,
        now=now,
        reset_lockout=True,
    )
    await token_repo.revoke_unexpired(existing.id, now=now)
    await session.commit()
    logger.info("Reset password and revoked active sessions for %s.", email)
    return "password_reset"


async def _run_seed_user(reset_password: bool) -> int:
    settings = get_settings()
    configure_logging(level=settings.log_level, json_logs=settings.log_json)
    engine = create_async_engine(
        settings.asyncpg_database_url(),
        pool_pre_ping=True,
        connect_args=settings.asyncpg_connect_args(),
    )
    sessionmaker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    try:
        async with sessionmaker() as session:
            outcome = await seed_user_in_session(
                session=session,
                settings=settings,
                reset_password=reset_password,
            )
            print(f"seed-user: {outcome}")
        return 0
    finally:
        await engine.dispose()


async def _run_scan_source(source_id: UUID, force: bool) -> int:
    settings = get_settings()
    configure_logging(level=settings.log_level, json_logs=settings.log_json)
    engine = create_async_engine(
        settings.asyncpg_database_url(),
        pool_pre_ping=True,
        connect_args=settings.asyncpg_connect_args(),
    )
    sessionmaker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    http_client = create_outbound_http_client(settings)
    try:
        async with sessionmaker() as session:
            job_repo = SqlAlchemyJobRepository(session=session)
            sink = JobIngestionSink(job_repo=job_repo, settings=settings)
            usecase = ScanSourceUseCase(
                source_repo=SqlAlchemyJobSourceRepository(session=session),
                scan_run_repo=SqlAlchemyScanRunRepository(session=session),
                http_client=http_client,
                uow=SqlAlchemyUnitOfWork(session=session),
                settings=settings,
                sink=sink,
            )
            run = await usecase.execute(source_id, force=force)
            if run is None:
                print(f"scan-source: skipped (source {source_id} missing or disabled)")
                return 1
            if sink.last_changed_job_ids:
                filter_repo = SqlAlchemyFilterRepository(session=session)
                profiles = await filter_repo.list_all_profiles()
                if profiles:
                    filter_service = FilterService(
                        filter_repo=filter_repo,
                        job_repo=job_repo,
                        uow=SqlAlchemyUnitOfWork(session=session),
                    )
                    for profile in profiles:
                        await filter_service.evaluate_jobs_for_profile(
                            profile, sink.last_changed_job_ids
                        )
            print(
                f"scan-source: status={run.status.value} seen={run.postings_seen} "
                f"new={run.postings_new} updated={run.postings_updated} "
                f"closed={run.postings_closed} http_requests={run.http_requests}"
            )
            return 0 if run.status.value == "succeeded" else 1
    finally:
        await http_client.aclose()
        await engine.dispose()


async def _run_explain_job(job_id: UUID) -> int:
    settings = get_settings()
    configure_logging(level=settings.log_level, json_logs=settings.log_json)
    engine = create_async_engine(
        settings.asyncpg_database_url(),
        pool_pre_ping=True,
        connect_args=settings.asyncpg_connect_args(),
    )
    sessionmaker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    try:
        async with sessionmaker() as session:
            job_repo = SqlAlchemyJobRepository(session=session)
            filter_repo = SqlAlchemyFilterRepository(session=session)
            inputs = await job_repo.get_evaluation_inputs([job_id])
            if not inputs:
                print(f"explain-job: job {job_id} not found")
                return 1
            item = inputs[0]
            profiles = await filter_repo.list_all_profiles()
            if not profiles:
                print("explain-job: no filter profile found in database")
                return 1
            profile = profiles[0]
            view = JobView(
                title=item.job.title,
                title_normalized=item.job.title_normalized,
                seniority=item.job.seniority,
                work_mode=item.job.work_mode,
                employment_type=item.job.employment_type,
                department=item.primary_posting.department,
                description_text=item.primary_posting.description_text,
                locations_parsed=item.primary_posting.locations_parsed,
                location_keys=item.job.location_keys,
                countries=item.job.countries,
            )
            outcome = evaluate_job(
                job=view,
                profile=profile,
                description_html=item.primary_posting.description_html,
            )
            print(f"Job:      {item.job.title} ({item.company_name or 'Unknown company'})")
            print(f"Decision: {outcome.decision.value.upper()}")
            print(f"Facts:    {outcome.extracted_facts.to_dict()}")
            print("Rules:")
            for r in outcome.rule_results:
                ev = f" | evidence: {r.evidence}" if r.evidence else ""
                print(f"  [{r.outcome.value.upper():7s}] {r.rule}: {r.message}{ev}")
        return 0
    finally:
        await engine.dispose()


async def _run_fitpathy(max_batches: int | None) -> int:
    settings = get_settings()
    configure_logging(level=settings.log_level, json_logs=settings.log_json)
    provider = build_llm_provider(settings)
    encryption_service = SecretEncryptionService(settings.encryption_key)

    engine = create_async_engine(
        settings.asyncpg_database_url(),
        pool_pre_ping=True,
        connect_args=settings.asyncpg_connect_args(),
    )
    sessionmaker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    try:
        async with sessionmaker() as session:
            filter_repo = SqlAlchemyFilterRepository(session=session)
            profiles = await filter_repo.list_all_profiles()
            if not profiles:
                print("run-fitpathy: no filter profiles found.")
                return 1
            service = FilterService(
                filter_repo=filter_repo,
                job_repo=SqlAlchemyJobRepository(session=session),
                uow=SqlAlchemyUnitOfWork(session=session),
                clock=SystemClock(),
                llm_provider=provider,
                settings=settings,
                app_repo=SqlAlchemyApplicationRepository(session=session),
                encryption_service=encryption_service,
            )
            for profile in profiles:
                summary = await service.evaluate_ai_pending_for_user(
                    profile.user_id, max_batches=max_batches
                )
                print(
                    f"run-fitpathy user={profile.user_id}: evaluated={summary.evaluated_jobs} "
                    f"approved={summary.approved_jobs} rejected={summary.rejected_jobs} "
                    f"batches={summary.batches_sent} rate_limited={summary.rate_limited} "
                    f"daily_limit_reached={summary.daily_limit_reached}"
                )
        return 0
    finally:
        await engine.dispose()


async def _run_worker(concurrency: int | None) -> int:
    settings = get_settings()
    configure_logging(level=settings.log_level, json_logs=settings.log_json)
    engine = create_async_engine(
        settings.asyncpg_database_url(),
        pool_pre_ping=True,
        connect_args=settings.asyncpg_connect_args(),
    )
    sessionmaker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    http_client = create_outbound_http_client(settings)
    procrastinate_app = create_procrastinate_app(settings=settings)

    runtime = WorkerRuntime(
        settings=settings,
        sessionmaker=sessionmaker,
        http_client=http_client,
        procrastinate_app=procrastinate_app,
        clock=SystemClock(),
    )
    set_worker_runtime(runtime)
    try:
        async with procrastinate_app.open_async():
            logger.info(
                "Starting Procrastinate worker (concurrency=%d).",
                concurrency or settings.worker_concurrency,
            )
            await procrastinate_app.run_worker_async(
                concurrency=concurrency or settings.worker_concurrency,
            )
        return 0
    finally:
        set_worker_runtime(None)
        await http_client.aclose()
        await engine.dispose()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="fitpath", description="FitPath management CLI")
    subparsers = parser.add_subparsers(dest="command", required=True)

    seed_parser = subparsers.add_parser(
        "seed-user",
        help="Idempotently create the predefined single-user account from environment variables.",
    )
    seed_parser.add_argument(
        "--reset-password",
        action="store_true",
        help="Explicitly update the existing user's password and revoke all active sessions.",
    )

    worker_parser = subparsers.add_parser(
        "worker",
        help="Run the Procrastinate background task worker and periodic scheduler.",
    )
    worker_parser.add_argument(
        "--concurrency",
        type=int,
        default=None,
        help="Override worker task concurrency.",
    )

    scan_parser = subparsers.add_parser(
        "scan-source",
        help="Synchronously scan a single job source by UUID (for debugging/manual runs).",
    )
    scan_parser.add_argument("source_id", type=UUID, help="UUID of the job source to scan.")
    scan_parser.add_argument(
        "--force",
        action="store_true",
        help="Run scan even if the source is disabled.",
    )

    explain_parser = subparsers.add_parser(
        "explain-job",
        help="Print extracted facts and rule-by-rule filtering explanation for a canonical job.",
    )
    explain_parser.add_argument("job_id", type=UUID, help="UUID of the canonical job.")

    fitpathy_parser = subparsers.add_parser(
        "run-fitpathy",
        help="Run Fitpathy AI batch evaluation synchronously on pending needs_review/relevant jobs.",
    )
    fitpathy_parser.add_argument(
        "--max-batches",
        type=int,
        default=None,
        help="Maximum number of Gemini batch requests to send in this run.",
    )

    args = parser.parse_args(argv)
    if args.command == "seed-user":
        return asyncio.run(_run_seed_user(reset_password=args.reset_password))
    if args.command == "scan-source":
        return asyncio.run(_run_scan_source(source_id=args.source_id, force=args.force))
    if args.command == "explain-job":
        return asyncio.run(_run_explain_job(job_id=args.job_id))
    if args.command == "run-fitpathy":
        return asyncio.run(_run_fitpathy(max_batches=args.max_batches))
    if args.command == "worker":
        configure_windows_event_loop()
        return asyncio.run(_run_worker(concurrency=args.concurrency))
    return 1


if __name__ == "__main__":
    sys.exit(main())

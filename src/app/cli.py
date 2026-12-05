import argparse
import asyncio
from datetime import UTC, datetime
import logging
import sys

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.config import Settings, get_settings
from app.modules.auth.application.helpers.hash_service import HashService
from app.modules.auth.domain.entities.user_entity import User
from app.modules.auth.infrastructure.repositories.sqlalchemy_refreshtoken_repository import (
    SqlAlchemyRefreshTokenRepository,
)
from app.modules.auth.infrastructure.repositories.sqlalchemy_user_repository import (
    SqlAlchemyUserRepository,
)
from app.shared.infrastructure.logging import configure_logging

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
    engine = create_async_engine(settings.database_url.unicode_string(), pool_pre_ping=True)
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

    args = parser.parse_args(argv)
    if args.command == "seed-user":
        return asyncio.run(_run_seed_user(reset_password=args.reset_password))
    return 1


if __name__ == "__main__":
    sys.exit(main())

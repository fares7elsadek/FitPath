import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy import pool
from sqlalchemy.engine import URL, Connection
from sqlalchemy.ext.asyncio import async_engine_from_config, create_async_engine
from sqlalchemy.schema import SchemaItem

from app.config import Settings, get_settings
from app.shared.infrastructure.database import Base
import app.shared.infrastructure.models  # noqa: F401

config = context.config

_DEFAULT_ALEMBIC_URL = "driver://user:pass@localhost/dbname"


def _configured_url() -> str | None:
    raw = config.get_main_option("sqlalchemy.url")
    if not raw or raw == _DEFAULT_ALEMBIC_URL:
        return None
    return raw


if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def include_object(
    obj: SchemaItem,
    name: str | None,
    type_: str,
    reflected: bool,
    compare_to: SchemaItem | None,
) -> bool:
    """Ignore Procrastinate-managed tables/indexes during Alembic autogenerate."""
    _ = obj, type_, reflected, compare_to
    return not (name and name.startswith("procrastinate_"))


def run_migrations_offline() -> None:
    url: str | URL = _configured_url() or get_settings().asyncpg_database_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        compare_server_default=True,
        include_object=include_object,
    )

    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
        compare_server_default=True,
        include_object=include_object,
    )

    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    configured = _configured_url()
    if configured is not None:
        connectable = async_engine_from_config(
            config.get_section(config.config_ini_section, {}),
            prefix="sqlalchemy.",
            poolclass=pool.NullPool,
        )
    else:
        settings: Settings = get_settings()
        connectable = create_async_engine(
            settings.asyncpg_database_url(),
            poolclass=pool.NullPool,
            connect_args=settings.asyncpg_connect_args(),
        )

    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)

    await connectable.dispose()


def run_migrations_online() -> None:
    connectable = config.attributes.get("connection", None)
    if connectable is not None:
        do_run_migrations(connectable)
        return
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()

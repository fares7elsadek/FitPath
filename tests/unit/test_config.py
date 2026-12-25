import psycopg.conninfo
from pydantic import ValidationError
import pytest
from sqlalchemy.engine import URL

from app.config import asyncpg_connect_args, normalize_asyncpg_url
from tests.conftest import make_test_settings


def test_settings_accepts_strong_jwt_secret() -> None:
    settings = make_test_settings(jwt_secret="a" * 32)
    assert settings.jwt_secret.get_secret_value() == "a" * 32
    assert settings.access_token_ttl_minutes == 15
    assert settings.refresh_token_ttl_days == 14
    assert settings.login_max_failures == 5
    assert settings.login_lockout_minutes == 15


def test_settings_rejects_short_jwt_secret() -> None:
    with pytest.raises(ValidationError, match="JWT_SECRET must be at least 32 characters"):
        make_test_settings(jwt_secret="too-short")


def test_settings_rejects_invalid_app_env() -> None:
    with pytest.raises(ValidationError):
        make_test_settings(app_env="staging")


def test_settings_rejects_unsupported_jwt_algorithm() -> None:
    with pytest.raises(ValidationError):
        make_test_settings(jwt_algorithm="none")


def test_database_url_constructed_from_discrete_db_fields_with_raw_password() -> None:
    raw_password = "p@ss/w:rd%#? &!'"
    settings = make_test_settings(
        db_user="fitpath",
        db_password=raw_password,
        db_host="fitpath.postgres.database.azure.com",
        db_port=5432,
        db_name="postgres",
        db_ssl="require",
    )

    url = settings.asyncpg_database_url()
    assert isinstance(url, URL)
    assert url == settings.database_url
    assert url.drivername == "postgresql+asyncpg"
    assert url.username == "fitpath"
    assert url.password == raw_password
    assert url.host == "fitpath.postgres.database.azure.com"
    assert url.port == 5432
    assert url.database == "postgres"
    assert dict(url.query) == {"ssl": "require"}
    assert settings.asyncpg_connect_args() == {}

    parsed_psycopg = psycopg.conninfo.conninfo_to_dict(settings.psycopg_database_url())
    assert parsed_psycopg["host"] == "fitpath.postgres.database.azure.com"
    assert parsed_psycopg["port"] == "5432"
    assert parsed_psycopg["dbname"] == "postgres"
    assert parsed_psycopg["user"] == "fitpath"
    assert parsed_psycopg["password"] == raw_password
    assert parsed_psycopg["sslmode"] == "require"


def test_pooler_host_connect_args_and_optional_ssl() -> None:
    pooler_settings = make_test_settings(
        db_host="ep-demo-pooler.eu-central-1.aws.neon.tech",
        db_ssl="require",
    )
    assert pooler_settings.asyncpg_connect_args() == {"statement_cache_size": 0}

    local_settings = make_test_settings(db_host="localhost", db_ssl=None)
    assert dict(local_settings.asyncpg_database_url().query) == {}
    parsed_local = psycopg.conninfo.conninfo_to_dict(local_settings.psycopg_database_url())
    assert "sslmode" not in parsed_local

    assert asyncpg_connect_args("postgresql+asyncpg://user:pass@localhost:5432/fitpath") == {}
    assert (
        normalize_asyncpg_url(
            "postgresql+asyncpg://user:pass@ep-demo-pooler.aws.neon.tech/neondb"
            "?sslmode=require&channel_binding=require"
        )
        == "postgresql+asyncpg://user:pass@ep-demo-pooler.aws.neon.tech/neondb?ssl=require"
    )

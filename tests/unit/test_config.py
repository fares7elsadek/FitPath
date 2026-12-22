from pydantic import ValidationError
import pytest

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


def test_neon_url_normalization_for_asyncpg_and_psycopg() -> None:
    neon_url = (
        "postgresql+asyncpg://user:pass@ep-demo-pooler.eu-central-1.aws.neon.tech/neondb"
        "?sslmode=require&channel_binding=require"
    )
    settings = make_test_settings(database_url=neon_url)
    assert settings.asyncpg_database_url() == (
        "postgresql+asyncpg://user:pass@ep-demo-pooler.eu-central-1.aws.neon.tech/neondb"
        "?ssl=require"
    )
    assert settings.psycopg_database_url() == (
        "postgresql://user:pass@ep-demo-pooler.eu-central-1.aws.neon.tech/neondb"
        "?sslmode=require&channel_binding=require"
    )
    assert settings.asyncpg_connect_args() == {"statement_cache_size": 0}
    assert asyncpg_connect_args("postgresql+asyncpg://user:pass@localhost:5432/fitpath") == {}
    assert (
        normalize_asyncpg_url("postgresql+asyncpg://user:pass@localhost:5432/fitpath")
        == "postgresql+asyncpg://user:pass@localhost:5432/fitpath"
    )

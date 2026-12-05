from pydantic import ValidationError
import pytest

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

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import EmailStr, PostgresDsn, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: Literal["dev", "test", "prod"] = "dev"
    database_url: PostgresDsn
    test_database_url: PostgresDsn | None = None
    db_echo: bool = False
    jwt_secret: SecretStr
    jwt_algorithm: Literal["HS256"] = "HS256"
    access_token_ttl_minutes: int = 15
    refresh_token_ttl_days: int = 14
    login_max_failures: int = 5
    login_lockout_minutes: int = 15
    seed_user_email: EmailStr | None = None
    seed_user_password: SecretStr | None = None
    seed_user_username: str = "admin"
    seed_user_firstname: str = "Admin"
    seed_user_lastname: str = "User"
    cors_origins: list[str] = []
    log_level: str = "INFO"
    log_json: bool = False
    app_name: str = "fitpath"
    app_version: str = "v1.0"

    @field_validator("jwt_secret")
    @classmethod
    def _strong_secret(cls, v: SecretStr) -> SecretStr:
        if len(v.get_secret_value()) < 32:
            raise ValueError("JWT_SECRET must be at least 32 characters")
        return v


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]

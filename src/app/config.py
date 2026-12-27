from functools import lru_cache
from pathlib import Path
from typing import Any, Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import psycopg.conninfo
from pydantic import AliasChoices, EmailStr, Field, PostgresDsn, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL

BASE_DIR = Path(__file__).resolve().parents[2]


def normalize_asyncpg_url(raw_url: str) -> str:
    """Translate libpq-only query params (sslmode, channel_binding) for asyncpg."""
    parts = urlsplit(raw_url)
    if not parts.query:
        return raw_url

    params = parse_qsl(parts.query, keep_blank_values=True)
    has_ssl = any(k == "ssl" for k, _ in params)
    cleaned: list[tuple[str, str]] = []
    for key, value in params:
        if key == "channel_binding":
            continue
        if key == "sslmode":
            if not has_ssl:
                cleaned.append(("ssl", value))
                has_ssl = True
            continue
        cleaned.append((key, value))

    return urlunsplit(parts._replace(query=urlencode(cleaned)))


def asyncpg_connect_args(raw_url: str) -> dict[str, Any]:
    """Return asyncpg connect_args (disables prepared statement cache on PgBouncer poolers)."""
    hostname = urlsplit(raw_url).hostname or ""
    if "-pooler." in hostname:
        return {"statement_cache_size": 0}
    return {}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: Literal["dev", "test", "prod"] = "dev"
    db_user: str
    db_password: str
    db_host: str
    db_port: int = 5432
    db_name: str
    db_ssl: str | None = "require"
    test_database_url: PostgresDsn | None = None
    db_echo: bool = False
    jwt_secret: SecretStr
    jwt_algorithm: Literal["HS256"] = "HS256"
    access_token_ttl_minutes: int = 15
    refresh_token_ttl_days: int = 14
    refresh_cookie_name: str = "fitpath_refresh_token"
    refresh_cookie_path: str = "/api/v1/auth"
    refresh_cookie_samesite: Literal["lax", "strict", "none"] = "lax"
    refresh_cookie_secure: bool | None = None
    refresh_cookie_domain: str | None = None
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

    # Outbound HTTP & rate limiting
    http_timeout_seconds: float = 20.0
    http_max_retries: int = 3
    http_rate_limit_per_second: float = 2.0
    http_user_agent: str = "FitPathBot/0.1 (+https://github.com/fares7elsadek/FitPath)"

    # Job source scanner & worker
    scanner_default_interval_minutes: int = 360
    scanner_min_interval_minutes: int = 15
    scanner_max_consecutive_failures: int = 5
    scanner_max_backoff_minutes: int = 10080  # 7 days
    scanner_anomaly_min_previous_count: int = 10
    scanner_anomaly_drop_ratio: float = 0.30
    worker_concurrency: int = 4

    # ats-scrapers library integration
    ats_scrapers_enabled: bool = True
    ats_scrapers_max_tier: int = 1
    ats_scrapers_scan_timeout_seconds: float = 180.0
    ats_scrapers_include_descriptions: bool = True
    ats_scrapers_allow_httpcloak: bool = True

    # Job ingestion, deduplication & filtering
    job_closure_missed_scans: int = 2
    job_dedupe_fuzzy_title_threshold: float = 92.0
    job_dedupe_fuzzy_desc_threshold: float = 0.85
    filtering_reevaluate_batch_size: int = 200

    # Fitpathy AI / LLM integration (calibrated for Gemini Free Tier: 15 RPM / 250K TPM / 500 RPD)
    llm_enabled: bool = True
    llm_agent_name: str = "Fitpathy"
    llm_api_key: SecretStr | None = Field(
        default=None,
        validation_alias=AliasChoices("LLM_API_KEY", "API_KEY"),
    )
    llm_api_url: str | None = Field(
        default=None,
        validation_alias=AliasChoices("LLM_API_URL", "API_URL"),
    )
    llm_generation_model_id: str = Field(
        default="gemini-2.5-flash-lite",
        validation_alias=AliasChoices("LLM_GENERATION_MODEL_ID", "GENERATION_MODEL_ID"),
    )
    llm_jobs_batch_size: int = Field(
        default=10,
        ge=1,
        le=25,
        validation_alias=AliasChoices("LLM_JOBS_BATCH_SIZE", "JOBS_BATCH_SIZE"),
    )
    llm_input_tokens_per_job: int = Field(default=700, ge=250, le=3000)
    llm_output_tokens_per_job: int = Field(default=180, ge=80, le=600)
    llm_max_input_tokens_cap: int = Field(default=16000, ge=1024, le=128000)
    llm_max_output_tokens_cap: int = Field(default=4096, ge=512, le=16384)
    llm_temperature: float = Field(
        default=0.1,
        ge=0.0,
        le=1.0,
        validation_alias=AliasChoices(
            "LLM_TEMPERATURE",
            "GENERATE_DEFAULT_TEMPERATURE",
            "DEFAULT_GENERATION_TEMPERATURE",
        ),
    )
    llm_thinking_budget: int | None = Field(default=None, ge=0, le=4096)
    llm_approval_min_match_pct: int = Field(default=60, ge=0, le=100)
    llm_max_batches_per_run: int = Field(default=5, ge=1, le=20)
    llm_min_seconds_between_requests: float = Field(default=4.5, ge=0.0, le=60.0)
    llm_max_requests_per_day: int = Field(default=400, ge=1, le=2000)

    @property
    def is_llm_configured(self) -> bool:
        return bool(
            self.llm_enabled
            and self.llm_api_key is not None
            and self.llm_api_key.get_secret_value().strip()
            and self.llm_generation_model_id.strip()
        )

    @field_validator("jwt_secret")
    @classmethod
    def _strong_secret(cls, v: SecretStr) -> SecretStr:
        if len(v.get_secret_value()) < 32:
            raise ValueError("JWT_SECRET must be at least 32 characters")
        return v

    def refresh_cookie_is_secure(self) -> bool:
        """Return whether the refresh token cookie should set the Secure attribute."""
        if self.refresh_cookie_secure is not None:
            return self.refresh_cookie_secure
        return self.app_env == "prod"

    @property
    def database_url(self) -> URL:
        """Build an asyncpg SQLAlchemy URL from discrete DB_* settings."""
        query: dict[str, str] = {}
        if self.db_ssl:
            query["ssl"] = self.db_ssl
        return URL.create(
            drivername="postgresql+asyncpg",
            username=self.db_user,
            password=self.db_password,
            host=self.db_host,
            port=self.db_port,
            database=self.db_name,
            query=query,
        )

    def asyncpg_database_url(self) -> URL:
        """Return an asyncpg-compatible SQLAlchemy URL."""
        return self.database_url

    def asyncpg_connect_args(self) -> dict[str, Any]:
        """Return connect_args for create_async_engine."""
        if "-pooler." in self.db_host:
            return {"statement_cache_size": 0}
        return {}

    def psycopg_database_url(self) -> str:
        """Return a libpq/psycopg-compatible PostgreSQL conninfo string."""
        params: dict[str, Any] = {
            "host": self.db_host,
            "port": self.db_port,
            "dbname": self.db_name,
            "user": self.db_user,
            "password": self.db_password,
        }
        if self.db_ssl:
            params["sslmode"] = self.db_ssl
        return psycopg.conninfo.make_conninfo(**params)


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]

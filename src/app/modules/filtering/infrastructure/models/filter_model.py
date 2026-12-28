from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy import (
    Enum as SQLAlchemyEnum,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.modules.filtering.domain.enums.AIProvider import AIProvider
from app.shared.infrastructure.database import Base


class FilterProfileModel(Base):
    __tablename__ = "job_filter_profiles"

    __table_args__ = (UniqueConstraint("user_id", name="uq_job_filter_profiles_user_id"),)

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    home_country_code: Mapped[str] = mapped_column(
        String(2),
        nullable=False,
        default="EG",
        server_default=text("'EG'"),
    )
    target_role_families: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[\"backend\", \"software_engineering\", \"platform\"]'::jsonb"),
    )
    include_title_keywords: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    exclude_title_keywords: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    excluded_seniority: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text(
            "'[\"senior\", \"staff\", \"principal\", \"lead\", \"manager\", \"director\", \"head_of\"]'::jsonb"
        ),
    )
    years_of_experience: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    experience_tolerance_years: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    known_skills: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text(
            "'[\"python\", \"fastapi\", \"postgresql\", \"docker\", \"sql\"]'::jsonb"
        ),
    )
    known_languages: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[\"english\", \"arabic\"]'::jsonb"),
    )
    accepted_work_modes: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[\"remote\", \"hybrid\", \"onsite\"]'::jsonb"),
    )
    relocation_regions: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[\"EU\", \"UK\", \"GCC\"]'::jsonb"),
    )
    excluded_employment_types: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[\"internship\", \"part_time\"]'::jsonb"),
    )
    unknown_visa_policy: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="needs_review",
        server_default=text("'needs_review'"),
    )
    respect_remote_scope: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )
    candidate_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    version: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
        onupdate=lambda: datetime.now(tz=UTC),
    )


class JobFilterEvaluationModel(Base):
    __tablename__ = "job_filter_evaluations"

    __table_args__ = (
        Index(
            "ix_job_filter_evaluations_user_stale",
            "user_id",
            "profile_version",
            "rules_version",
        ),
    )

    job_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("jobs.id", ondelete="CASCADE"),
        primary_key=True,
    )
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    decision: Mapped[str] = mapped_column(String(32), nullable=False)
    rule_results: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    extracted_facts: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    profile_version: Mapped[int] = mapped_column(Integer, nullable=False)
    rules_version: Mapped[int] = mapped_column(Integer, nullable=False)
    evaluated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
    )


class JobDecisionOverrideModel(Base):
    __tablename__ = "job_decision_overrides"

    job_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("jobs.id", ondelete="CASCADE"),
        primary_key=True,
    )
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    decision: Mapped[str] = mapped_column(String(32), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
        onupdate=lambda: datetime.now(tz=UTC),
    )


class JobAIEvaluationModel(Base):
    __tablename__ = "job_ai_evaluations"

    __table_args__ = (
        Index(
            "ix_job_ai_evaluations_user_fresh",
            "user_id",
            "profile_version",
            "prompt_version",
        ),
        Index("ix_job_ai_evaluations_match", "match_percentage"),
    )

    job_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("jobs.id", ondelete="CASCADE"),
        primary_key=True,
    )
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    model_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("ai_models.id", ondelete="CASCADE"),
        nullable=False,
    )
    prompt_version: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    stage1_decision: Mapped[str] = mapped_column(String(32), nullable=False)
    decision: Mapped[str] = mapped_column(String(32), nullable=False)
    match_percentage: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    strengths: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    concerns: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    profile_version: Mapped[int] = mapped_column(Integer, nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    evaluated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
    )


class AIEvaluationBatchModel(Base):
    __tablename__ = "ai_evaluation_batches"

    __table_args__ = (
        Index("ix_ai_evaluation_batches_created_at", "created_at"),
        Index(
            "ix_ai_evaluation_batches_user_model_created",
            "user_id",
            "model_id",
            "created_at",
        ),
    )

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    model_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("ai_models.id", ondelete="CASCADE"),
        nullable=False,
    )
    jobs_count: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    input_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    output_tokens: Mapped[int | None] = mapped_column(Integer, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
    )


class AIModel(Base):
    __tablename__ = "ai_models"

    __table_args__ = (
        # Prevent duplicate priorities per user and agent.
        UniqueConstraint(
            "user_id",
            "agent_name",
            "priority",
            name="uq_ai_model_user_agent_priority",
        ),

        # Validate configuration values.
        CheckConstraint("priority >= 1", name="ck_ai_model_priority"),
        CheckConstraint("jobs_batch_size > 0", name="ck_ai_model_batch_size"),
        CheckConstraint("input_tokens_per_job > 0", name="ck_ai_model_input_tokens"),
        CheckConstraint("output_tokens_per_job > 0", name="ck_ai_model_output_tokens"),
        CheckConstraint("max_input_tokens > 0", name="ck_ai_model_max_input"),
        CheckConstraint("max_output_tokens > 0", name="ck_ai_model_max_output"),
        CheckConstraint(
            "temperature >= 0 AND temperature <= 2",
            name="ck_ai_model_temperature",
        ),
        CheckConstraint(
            "approval_min_match_pct BETWEEN 0 AND 100",
            name="ck_ai_model_approval_pct",
        ),
        CheckConstraint("max_batches_per_run > 0", name="ck_ai_model_max_batches"),
        CheckConstraint(
            "min_seconds_between_requests >= 0",
            name="ck_ai_model_request_interval",
        ),
        CheckConstraint(
            "max_requests_per_day > 0",
            name="ck_ai_model_daily_requests",
        ),

        Index(
            "ix_ai_models_user_enabled_priority",
            "user_id",
            "enabled",
            "priority",
        ),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
    )

    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )

    agent_name: Mapped[str] = mapped_column(
        String(40),
        nullable=False,
        default="Fitpathy",
        server_default=text("'Fitpathy'"),
    )

    provider: Mapped[AIProvider] = mapped_column(
        SQLAlchemyEnum(
            AIProvider,
            name="ai_provider_enum",
            values_callable=lambda enum: [e.value for e in enum],
        ),
        nullable=False,
        default=AIProvider.GEMINI,
        server_default=text("'gemini'"),
    )

    model_id: Mapped[str] = mapped_column(String(100), nullable=False)

    priority: Mapped[int] = mapped_column(Integer, nullable=False)

    enabled: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )

    encrypted_api_key: Mapped[str] = mapped_column(
        String,
        nullable=False,
    )

    # Batching configuration
    jobs_batch_size: Mapped[int] = mapped_column(
        Integer, nullable=False, default=10, server_default=text("10")
    )

    input_tokens_per_job: Mapped[int] = mapped_column(
        Integer, nullable=False, default=700, server_default=text("700")
    )

    output_tokens_per_job: Mapped[int] = mapped_column(
        Integer, nullable=False, default=180, server_default=text("180")
    )

    max_input_tokens: Mapped[int] = mapped_column(
        Integer, nullable=False, default=16000, server_default=text("16000")
    )

    max_output_tokens: Mapped[int] = mapped_column(
        Integer, nullable=False, default=4096, server_default=text("4096")
    )

    # Generation configuration
    temperature: Mapped[float] = mapped_column(
        Float, nullable=False, default=0.1, server_default=text("0.1")
    )

    # Evaluation configuration
    approval_min_match_pct: Mapped[int] = mapped_column(
        Integer, nullable=False, default=60, server_default=text("60")
    )

    # Rate limiting configuration
    max_batches_per_run: Mapped[int] = mapped_column(
        Integer, nullable=False, default=5, server_default=text("5")
    )

    min_seconds_between_requests: Mapped[int] = mapped_column(
        Integer, nullable=False, default=20, server_default=text("20")
    )

    max_requests_per_day: Mapped[int] = mapped_column(
        Integer, nullable=False, default=400, server_default=text("400")
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
        onupdate=lambda: datetime.now(tz=UTC),
    )

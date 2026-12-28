"""add multi-model ai_models table and link ai evaluations/batches by FK

Revision ID: a1b2c3d4e510
Revises: 9c4d7e6f5a09
Create Date: 2026-12-28 15:00:00.000000

"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "a1b2c3d4e510"
down_revision: str | Sequence[str] | None = "9c4d7e6f5a09"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


AI_PROVIDER_ENUM = postgresql.ENUM(
    "gemini",
    "openai",
    "anthropic",
    "deepseek",
    "mistral",
    name="ai_provider_enum",
    create_type=False,
)


def upgrade() -> None:
    bind = op.get_bind()
    postgresql.ENUM(
        "gemini",
        "openai",
        "anthropic",
        "deepseek",
        "mistral",
        name="ai_provider_enum",
    ).create(bind, checkfirst=True)

    op.create_table(
        "ai_models",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "agent_name",
            sa.String(length=40),
            nullable=False,
            server_default=sa.text("'Fitpathy'"),
        ),
        sa.Column(
            "provider",
            AI_PROVIDER_ENUM,
            nullable=False,
            server_default=sa.text("'gemini'"),
        ),
        sa.Column("model_id", sa.String(length=100), nullable=False),
        sa.Column("priority", sa.Integer(), nullable=False),
        sa.Column(
            "enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column("encrypted_api_key", sa.String(), nullable=False),
        sa.Column(
            "jobs_batch_size",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("10"),
        ),
        sa.Column(
            "input_tokens_per_job",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("700"),
        ),
        sa.Column(
            "output_tokens_per_job",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("180"),
        ),
        sa.Column(
            "max_input_tokens",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("16000"),
        ),
        sa.Column(
            "max_output_tokens",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("4096"),
        ),
        sa.Column(
            "temperature",
            sa.Float(),
            nullable=False,
            server_default=sa.text("0.1"),
        ),
        sa.Column(
            "approval_min_match_pct",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("60"),
        ),
        sa.Column(
            "max_batches_per_run",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("5"),
        ),
        sa.Column(
            "min_seconds_between_requests",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("20"),
        ),
        sa.Column(
            "max_requests_per_day",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("400"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.UniqueConstraint(
            "user_id",
            "agent_name",
            "priority",
            name="uq_ai_model_user_agent_priority",
        ),
        sa.CheckConstraint("priority >= 1", name="ck_ai_model_priority"),
        sa.CheckConstraint("jobs_batch_size > 0", name="ck_ai_model_batch_size"),
        sa.CheckConstraint("input_tokens_per_job > 0", name="ck_ai_model_input_tokens"),
        sa.CheckConstraint("output_tokens_per_job > 0", name="ck_ai_model_output_tokens"),
        sa.CheckConstraint("max_input_tokens > 0", name="ck_ai_model_max_input"),
        sa.CheckConstraint("max_output_tokens > 0", name="ck_ai_model_max_output"),
        sa.CheckConstraint(
            "temperature >= 0 AND temperature <= 2",
            name="ck_ai_model_temperature",
        ),
        sa.CheckConstraint(
            "approval_min_match_pct BETWEEN 0 AND 100",
            name="ck_ai_model_approval_pct",
        ),
        sa.CheckConstraint("max_batches_per_run > 0", name="ck_ai_model_max_batches"),
        sa.CheckConstraint(
            "min_seconds_between_requests >= 0",
            name="ck_ai_model_request_interval",
        ),
        sa.CheckConstraint(
            "max_requests_per_day > 0",
            name="ck_ai_model_daily_requests",
        ),
    )
    op.create_index(
        "ix_ai_models_user_enabled_priority",
        "ai_models",
        ["user_id", "enabled", "priority"],
    )

    # Clear legacy .env string-keyed AI evaluation/batch rows before converting model_id to UUID FK
    op.execute("DELETE FROM ai_evaluation_batches")
    op.execute("DELETE FROM job_ai_evaluations")

    op.drop_column("job_ai_evaluations", "agent_name")
    op.alter_column(
        "job_ai_evaluations",
        "model_id",
        existing_type=sa.String(length=100),
        type_=postgresql.UUID(as_uuid=True),
        postgresql_using="model_id::uuid",
        existing_nullable=False,
    )
    op.create_foreign_key(
        "fk_job_ai_evaluations_model_id",
        "job_ai_evaluations",
        "ai_models",
        ["model_id"],
        ["id"],
        ondelete="CASCADE",
    )

    op.drop_column("ai_evaluation_batches", "agent_name")
    op.alter_column(
        "ai_evaluation_batches",
        "model_id",
        existing_type=sa.String(length=100),
        type_=postgresql.UUID(as_uuid=True),
        postgresql_using="model_id::uuid",
        existing_nullable=False,
    )
    op.create_foreign_key(
        "fk_ai_evaluation_batches_model_id",
        "ai_evaluation_batches",
        "ai_models",
        ["model_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index(
        "ix_ai_evaluation_batches_user_model_created",
        "ai_evaluation_batches",
        ["user_id", "model_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_ai_evaluation_batches_user_model_created",
        table_name="ai_evaluation_batches",
    )
    op.drop_constraint(
        "fk_ai_evaluation_batches_model_id",
        "ai_evaluation_batches",
        type_="foreignkey",
    )
    op.alter_column(
        "ai_evaluation_batches",
        "model_id",
        existing_type=postgresql.UUID(as_uuid=True),
        type_=sa.String(length=100),
        postgresql_using="model_id::text",
        existing_nullable=False,
    )
    op.add_column(
        "ai_evaluation_batches",
        sa.Column(
            "agent_name",
            sa.String(length=40),
            nullable=False,
            server_default=sa.text("'Fitpathy'"),
        ),
    )

    op.drop_constraint(
        "fk_job_ai_evaluations_model_id",
        "job_ai_evaluations",
        type_="foreignkey",
    )
    op.alter_column(
        "job_ai_evaluations",
        "model_id",
        existing_type=postgresql.UUID(as_uuid=True),
        type_=sa.String(length=100),
        postgresql_using="model_id::text",
        existing_nullable=False,
    )
    op.add_column(
        "job_ai_evaluations",
        sa.Column(
            "agent_name",
            sa.String(length=40),
            nullable=False,
            server_default=sa.text("'Fitpathy'"),
        ),
    )

    op.drop_index("ix_ai_models_user_enabled_priority", table_name="ai_models")
    op.drop_table("ai_models")

    bind = op.get_bind()
    postgresql.ENUM(name="ai_provider_enum").drop(bind, checkfirst=True)

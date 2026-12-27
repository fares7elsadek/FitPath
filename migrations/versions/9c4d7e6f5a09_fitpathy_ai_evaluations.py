"""add fitpathy ai evaluations and candidate summary

Revision ID: 9c4d7e6f5a09
Revises: 8b3c6d5e4f08
Create Date: 2026-12-27 14:35:00.000000

"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "9c4d7e6f5a09"
down_revision: str | Sequence[str] | None = "8b3c6d5e4f08"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Widen decision columns to fit 'approved_by_fitpathy' and future agent statuses
    op.alter_column(
        "jobs",
        "filter_decision",
        existing_type=sa.String(length=20),
        type_=sa.String(length=32),
        existing_nullable=False,
    )
    op.alter_column(
        "job_filter_evaluations",
        "decision",
        existing_type=sa.String(length=20),
        type_=sa.String(length=32),
        existing_nullable=False,
    )
    op.alter_column(
        "job_decision_overrides",
        "decision",
        existing_type=sa.String(length=20),
        type_=sa.String(length=32),
        existing_nullable=False,
    )

    # Candidate bio / mini CV context on filter profile for Fitpathy AI evaluation
    op.add_column(
        "job_filter_profiles",
        sa.Column("candidate_summary", sa.Text(), nullable=True),
    )

    # Stage-2 Fitpathy AI evaluation results (1 row per canonical job)
    op.create_table(
        "job_ai_evaluations",
        sa.Column(
            "job_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("jobs.id", ondelete="CASCADE"),
            primary_key=True,
            nullable=False,
        ),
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
        sa.Column("model_id", sa.String(length=100), nullable=False),
        sa.Column(
            "prompt_version",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column("stage1_decision", sa.String(length=32), nullable=False),
        sa.Column("decision", sa.String(length=32), nullable=False),
        sa.Column("match_percentage", sa.SmallInteger(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column(
            "strengths",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "concerns",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("profile_version", sa.Integer(), nullable=False),
        sa.Column("content_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "evaluated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index(
        "ix_job_ai_evaluations_user_fresh",
        "job_ai_evaluations",
        ["user_id", "profile_version", "prompt_version"],
    )
    op.create_index(
        "ix_job_ai_evaluations_match",
        "job_ai_evaluations",
        ["match_percentage"],
    )

    # Lightweight batch execution audit log for free-tier RPD budget enforcement & observability
    op.create_table(
        "ai_evaluation_batches",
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
        sa.Column("model_id", sa.String(length=100), nullable=False),
        sa.Column("jobs_count", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("input_tokens", sa.Integer(), nullable=True),
        sa.Column("output_tokens", sa.Integer(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index(
        "ix_ai_evaluation_batches_created_at",
        "ai_evaluation_batches",
        ["created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_ai_evaluation_batches_created_at", table_name="ai_evaluation_batches")
    op.drop_table("ai_evaluation_batches")
    op.drop_index("ix_job_ai_evaluations_match", table_name="job_ai_evaluations")
    op.drop_index("ix_job_ai_evaluations_user_fresh", table_name="job_ai_evaluations")
    op.drop_table("job_ai_evaluations")
    op.drop_column("job_filter_profiles", "candidate_summary")

    op.execute(
        "UPDATE jobs SET filter_decision = 'relevant' "
        "WHERE filter_decision = 'approved_by_fitpathy'"
    )
    op.alter_column(
        "job_decision_overrides",
        "decision",
        existing_type=sa.String(length=32),
        type_=sa.String(length=20),
        existing_nullable=False,
    )
    op.alter_column(
        "job_filter_evaluations",
        "decision",
        existing_type=sa.String(length=32),
        type_=sa.String(length=20),
        existing_nullable=False,
    )
    op.alter_column(
        "jobs",
        "filter_decision",
        existing_type=sa.String(length=32),
        type_=sa.String(length=20),
        existing_nullable=False,
    )

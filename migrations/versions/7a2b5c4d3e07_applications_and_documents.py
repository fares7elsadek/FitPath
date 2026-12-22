"""create application tracking, settings, yaml documents, interviews, and events tables

Revision ID: 7a2b5c4d3e07
Revises: 6f1a4b3c2d06
Create Date: 2026-12-23 01:25:00.000000

"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "7a2b5c4d3e07"
down_revision: str | Sequence[str] | None = "6f1a4b3c2d06"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "application_settings",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "candidate_name",
            sa.String(length=150),
            nullable=False,
            server_default=sa.text("''"),
        ),
        sa.Column(
            "prompt_template",
            sa.Text(),
            nullable=False,
            server_default=sa.text("''"),
        ),
        sa.Column("base_cv_yaml", sa.Text(), nullable=True),
        sa.Column(
            "filename_pattern",
            sa.String(length=255),
            nullable=False,
            server_default=sa.text("'{candidate_name}_{job_title}_{company_name}_{doc_type}'"),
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
        sa.UniqueConstraint("user_id", name="uq_application_settings_user_id"),
    )

    op.create_table(
        "applications",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "job_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("jobs.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "company_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("companies.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("company_name", sa.String(length=255), nullable=False),
        sa.Column("job_title", sa.String(length=500), nullable=False),
        sa.Column("job_url", sa.Text(), nullable=True),
        sa.Column("location_summary", sa.String(length=255), nullable=True),
        sa.Column("work_mode", sa.String(length=20), nullable=True),
        sa.Column(
            "job_description",
            sa.Text(),
            nullable=False,
            server_default=sa.text("''"),
        ),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'preparing'"),
        ),
        sa.Column("applied_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("next_follow_up_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("recruiter_name", sa.String(length=200), nullable=True),
        sa.Column("recruiter_email", sa.String(length=255), nullable=True),
        sa.Column("recruiter_url", sa.Text(), nullable=True),
        sa.Column("salary_expected", sa.String(length=120), nullable=True),
        sa.Column("salary_offered", sa.String(length=120), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "status_changed_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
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
    )
    op.create_index(
        "uq_applications_user_job_id",
        "applications",
        ["user_id", "job_id"],
        unique=True,
        postgresql_where=sa.text("job_id IS NOT NULL"),
    )
    op.create_index(
        "ix_applications_user_status_updated",
        "applications",
        ["user_id", "status", "updated_at"],
    )
    op.create_index(
        "ix_applications_user_follow_up",
        "applications",
        ["user_id", "next_follow_up_at"],
        postgresql_where=sa.text("next_follow_up_at IS NOT NULL"),
    )
    op.create_index("ix_applications_job_id", "applications", ["job_id"])

    op.create_table(
        "application_documents",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "application_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("applications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("doc_type", sa.String(length=20), nullable=False),
        sa.Column("yaml_content", sa.Text(), nullable=False),
        sa.Column(
            "version",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column("last_generated_at", sa.DateTime(timezone=True), nullable=True),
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
            "application_id",
            "doc_type",
            name="uq_application_documents_app_doc_type",
        ),
    )

    op.create_table(
        "application_interviews",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "application_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("applications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("round_name", sa.String(length=150), nullable=False),
        sa.Column(
            "kind",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'technical'"),
        ),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("interviewer_name", sa.String(length=200), nullable=True),
        sa.Column("meeting_url", sa.Text(), nullable=True),
        sa.Column(
            "outcome",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'pending'"),
        ),
        sa.Column("notes", sa.Text(), nullable=True),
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
    )
    op.create_index(
        "ix_application_interviews_app_scheduled",
        "application_interviews",
        ["application_id", "scheduled_at"],
    )

    op.create_table(
        "application_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "application_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("applications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("event_type", sa.String(length=32), nullable=False),
        sa.Column("from_status", sa.String(length=32), nullable=True),
        sa.Column("to_status", sa.String(length=32), nullable=True),
        sa.Column("message", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index(
        "ix_application_events_app_created",
        "application_events",
        ["application_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_application_events_app_created", table_name="application_events")
    op.drop_table("application_events")
    op.drop_index("ix_application_interviews_app_scheduled", table_name="application_interviews")
    op.drop_table("application_interviews")
    op.drop_table("application_documents")
    op.drop_index("ix_applications_job_id", table_name="applications")
    op.drop_index("ix_applications_user_follow_up", table_name="applications")
    op.drop_index("ix_applications_user_status_updated", table_name="applications")
    op.drop_index("uq_applications_user_job_id", table_name="applications")
    op.drop_table("applications")
    op.drop_table("application_settings")

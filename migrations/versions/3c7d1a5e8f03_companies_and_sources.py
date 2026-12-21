"""create companies, company_aliases, job_sources, and scan_runs tables

Revision ID: 3c7d1a5e8f03
Revises: 2a9c4e7f1b02
Create Date: 2026-12-21 20:10:00.000000
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "3c7d1a5e8f03"
down_revision: str | Sequence[str] | None = "2a9c4e7f1b02"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "companies",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("normalized_name", sa.String(length=200), nullable=False),
        sa.Column("website_domain", sa.String(length=255), nullable=True),
        sa.Column("careers_url", sa.Text(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name="pk_companies"),
        sa.UniqueConstraint("normalized_name", name="uq_companies_normalized_name"),
    )
    op.create_index(
        "uq_companies_website_domain",
        "companies",
        ["website_domain"],
        unique=True,
        postgresql_where=sa.text("website_domain IS NOT NULL"),
    )
    op.create_index(
        "ix_companies_normalized_name_trgm",
        "companies",
        ["normalized_name"],
        unique=False,
        postgresql_using="gin",
        postgresql_ops={"normalized_name": "gin_trgm_ops"},
    )

    op.create_table(
        "company_aliases",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("company_id", sa.UUID(), nullable=False),
        sa.Column("alias", sa.String(length=200), nullable=False),
        sa.Column("alias_normalized", sa.String(length=200), nullable=False),
        sa.ForeignKeyConstraint(
            ["company_id"],
            ["companies.id"],
            name="fk_company_aliases_company_id_companies",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_company_aliases"),
        sa.UniqueConstraint("alias_normalized", name="uq_company_aliases_alias_normalized"),
    )
    op.create_index("ix_company_aliases_company_id", "company_aliases", ["company_id"], unique=False)

    op.create_table(
        "job_sources",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("company_id", sa.UUID(), nullable=True),
        sa.Column("provider_kind", sa.String(length=50), nullable=False),
        sa.Column("provider_key", sa.String(length=255), nullable=False),
        sa.Column("display_name", sa.String(length=200), nullable=False),
        sa.Column("careers_url", sa.Text(), nullable=True),
        sa.Column(
            "config",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("enabled", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column(
            "scan_interval_minutes",
            sa.Integer(),
            server_default=sa.text("360"),
            nullable=False,
        ),
        sa.Column("next_scan_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_scan_started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_success_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column(
            "consecutive_failures",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column("last_posting_count", sa.Integer(), nullable=True),
        sa.Column(
            "provider_state",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.CheckConstraint("scan_interval_minutes >= 15", name="ck_job_sources_scan_interval_min"),
        sa.ForeignKeyConstraint(
            ["company_id"],
            ["companies.id"],
            name="fk_job_sources_company_id_companies",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_job_sources"),
        sa.UniqueConstraint(
            "provider_kind",
            "provider_key",
            name="uq_job_sources_provider_kind_provider_key",
        ),
    )
    op.create_index("ix_job_sources_company_id", "job_sources", ["company_id"], unique=False)
    op.create_index(
        "ix_job_sources_due",
        "job_sources",
        ["next_scan_at"],
        unique=False,
        postgresql_where=sa.text("enabled = true"),
    )

    op.create_table(
        "scan_runs",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("source_id", sa.UUID(), nullable=False),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "status",
            sa.String(length=30),
            server_default=sa.text("'running'"),
            nullable=False,
        ),
        sa.Column("is_complete", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("postings_seen", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("postings_new", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("postings_updated", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("postings_closed", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("http_requests", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("error_type", sa.String(length=100), nullable=True),
        sa.Column("error_detail", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["source_id"],
            ["job_sources.id"],
            name="fk_scan_runs_source_id_job_sources",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_scan_runs"),
    )
    op.create_index(
        "ix_scan_runs_source_started",
        "scan_runs",
        ["source_id", sa.text("started_at DESC")],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_scan_runs_source_started", table_name="scan_runs")
    op.drop_table("scan_runs")

    op.drop_index("ix_job_sources_due", table_name="job_sources")
    op.drop_index("ix_job_sources_company_id", table_name="job_sources")
    op.drop_table("job_sources")

    op.drop_index("ix_company_aliases_company_id", table_name="company_aliases")
    op.drop_table("company_aliases")

    op.drop_index("ix_companies_normalized_name_trgm", table_name="companies")
    op.drop_index("uq_companies_website_domain", table_name="companies")
    op.drop_table("companies")

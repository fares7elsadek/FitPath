"""create jobs, job_postings, unmerge pairs, and filtering tables

Revision ID: 6f1a4b3c2d06
Revises: 5e9f3a2b1c05
Create Date: 2026-12-22 22:50:00.000000

"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "6f1a4b3c2d06"
down_revision: str | Sequence[str] | None = "5e9f3a2b1c05"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "jobs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "company_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("companies.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("primary_posting_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("title", sa.String(length=500), nullable=False),
        sa.Column("title_normalized", sa.String(length=500), nullable=False),
        sa.Column("seniority", sa.String(length=32), nullable=True),
        sa.Column(
            "location_keys",
            postgresql.ARRAY(sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::text[]"),
        ),
        sa.Column(
            "countries",
            postgresql.ARRAY(sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::text[]"),
        ),
        sa.Column("work_mode", sa.String(length=20), nullable=True),
        sa.Column("employment_type", sa.String(length=32), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'open'"),
        ),
        sa.Column(
            "posting_count",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column(
            "is_repost",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "first_seen_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "last_seen_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "filter_decision",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'pending'"),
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
        "ix_jobs_decision_status_first_seen",
        "jobs",
        ["filter_decision", "status", "first_seen_at"],
    )
    op.create_index("ix_jobs_company_status", "jobs", ["company_id", "status"])
    op.create_index(
        "ix_jobs_countries_gin",
        "jobs",
        ["countries"],
        postgresql_using="gin",
    )
    op.create_index(
        "ix_jobs_title_trgm",
        "jobs",
        ["title_normalized"],
        postgresql_using="gin",
        postgresql_ops={"title_normalized": "gin_trgm_ops"},
    )

    op.create_table(
        "job_postings",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "source_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("job_sources.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("external_id", sa.String(length=255), nullable=False),
        sa.Column(
            "canonical_job_id",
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
        sa.Column("title", sa.String(length=500), nullable=False),
        sa.Column("title_normalized", sa.String(length=500), nullable=False),
        sa.Column("seniority", sa.String(length=32), nullable=True),
        sa.Column(
            "locations_raw",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "locations_parsed",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("work_mode", sa.String(length=20), nullable=True),
        sa.Column(
            "work_mode_source",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'inferred'"),
        ),
        sa.Column("employment_type", sa.String(length=32), nullable=True),
        sa.Column("department", sa.String(length=255), nullable=True),
        sa.Column("requisition_id", sa.String(length=255), nullable=True),
        sa.Column("description_html", sa.Text(), nullable=True),
        sa.Column(
            "description_text",
            sa.Text(),
            nullable=False,
            server_default=sa.text("''"),
        ),
        sa.Column("salary_min", sa.Numeric(precision=14, scale=2), nullable=True),
        sa.Column("salary_max", sa.Numeric(precision=14, scale=2), nullable=True),
        sa.Column("salary_currency", sa.String(length=10), nullable=True),
        sa.Column("salary_interval", sa.String(length=32), nullable=True),
        sa.Column("posting_url", sa.Text(), nullable=False),
        sa.Column("apply_url", sa.Text(), nullable=False),
        sa.Column("url_normalized", sa.Text(), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("content_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'open'"),
        ),
        sa.Column(
            "first_seen_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "last_seen_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column("content_changed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "missed_scans",
            sa.SmallInteger(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "raw_payload",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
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
            "source_id",
            "external_id",
            name="uq_job_postings_source_external_id",
        ),
    )
    op.create_index("ix_job_postings_canonical_job_id", "job_postings", ["canonical_job_id"])
    op.create_index("ix_job_postings_company_status", "job_postings", ["company_id", "status"])
    op.create_index("ix_job_postings_source_status", "job_postings", ["source_id", "status"])
    op.create_index("ix_job_postings_company_url", "job_postings", ["company_id", "url_normalized"])
    op.create_index(
        "ix_job_postings_company_req_id",
        "job_postings",
        ["company_id", "requisition_id"],
        postgresql_where=sa.text("requisition_id IS NOT NULL"),
    )
    op.create_index(
        "ix_job_postings_title_trgm",
        "job_postings",
        ["title_normalized"],
        postgresql_using="gin",
        postgresql_ops={"title_normalized": "gin_trgm_ops"},
    )

    op.create_foreign_key(
        "fk_jobs_primary_posting_id",
        "jobs",
        "job_postings",
        ["primary_posting_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.create_table(
        "job_unmerge_pairs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "posting_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("job_postings.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "blocked_job_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("jobs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.UniqueConstraint(
            "posting_id",
            "blocked_job_id",
            name="uq_job_unmerge_pairs_posting_job",
        ),
    )

    op.create_table(
        "job_filter_profiles",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "home_country_code",
            sa.String(length=2),
            nullable=False,
            server_default=sa.text("'EG'"),
        ),
        sa.Column(
            "target_role_families",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[\"backend\", \"software_engineering\", \"platform\"]'::jsonb"),
        ),
        sa.Column(
            "include_title_keywords",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "exclude_title_keywords",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "excluded_seniority",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text(
                "'[\"senior\", \"staff\", \"principal\", \"lead\", \"manager\", \"director\", \"head_of\"]'::jsonb"
            ),
        ),
        sa.Column(
            "years_of_experience",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column(
            "experience_tolerance_years",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column(
            "known_skills",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text(
                "'[\"python\", \"fastapi\", \"postgresql\", \"docker\", \"sql\"]'::jsonb"
            ),
        ),
        sa.Column(
            "known_languages",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[\"english\", \"arabic\"]'::jsonb"),
        ),
        sa.Column(
            "accepted_work_modes",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[\"remote\", \"hybrid\", \"onsite\"]'::jsonb"),
        ),
        sa.Column(
            "relocation_regions",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[\"EU\", \"UK\", \"GCC\"]'::jsonb"),
        ),
        sa.Column(
            "excluded_employment_types",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[\"internship\", \"part_time\"]'::jsonb"),
        ),
        sa.Column(
            "unknown_visa_policy",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'needs_review'"),
        ),
        sa.Column(
            "respect_remote_scope",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column(
            "version",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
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
        sa.UniqueConstraint("user_id", name="uq_job_filter_profiles_user_id"),
    )

    op.create_table(
        "job_filter_evaluations",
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
        sa.Column("decision", sa.String(length=20), nullable=False),
        sa.Column(
            "rule_results",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "extracted_facts",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("profile_version", sa.Integer(), nullable=False),
        sa.Column("rules_version", sa.Integer(), nullable=False),
        sa.Column(
            "evaluated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index(
        "ix_job_filter_evaluations_user_stale",
        "job_filter_evaluations",
        ["user_id", "profile_version", "rules_version"],
    )

    op.create_table(
        "job_decision_overrides",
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
        sa.Column("decision", sa.String(length=20), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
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


def downgrade() -> None:
    op.drop_table("job_decision_overrides")
    op.drop_index("ix_job_filter_evaluations_user_stale", table_name="job_filter_evaluations")
    op.drop_table("job_filter_evaluations")
    op.drop_table("job_filter_profiles")
    op.drop_table("job_unmerge_pairs")
    op.drop_constraint("fk_jobs_primary_posting_id", "jobs", type_="foreignkey")
    op.drop_index("ix_job_postings_title_trgm", table_name="job_postings")
    op.drop_index("ix_job_postings_company_req_id", table_name="job_postings")
    op.drop_index("ix_job_postings_company_url", table_name="job_postings")
    op.drop_index("ix_job_postings_source_status", table_name="job_postings")
    op.drop_index("ix_job_postings_company_status", table_name="job_postings")
    op.drop_index("ix_job_postings_canonical_job_id", table_name="job_postings")
    op.drop_table("job_postings")
    op.drop_index("ix_jobs_title_trgm", table_name="jobs")
    op.drop_index("ix_jobs_countries_gin", table_name="jobs")
    op.drop_index("ix_jobs_company_status", table_name="jobs")
    op.drop_index("ix_jobs_decision_status_first_seen", table_name="jobs")
    op.drop_table("jobs")

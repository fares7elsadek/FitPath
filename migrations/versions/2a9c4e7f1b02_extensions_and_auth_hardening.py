"""enable extensions and harden auth tables

Revision ID: 2a9c4e7f1b02
Revises: 18be07715d44
Create Date: 2026-12-05 23:25:00.000000
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "2a9c4e7f1b02"
down_revision: str | Sequence[str] | None = "18be07715d44"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    op.execute("CREATE EXTENSION IF NOT EXISTS citext")

    op.alter_column(
        "users",
        "email",
        existing_type=sa.String(length=254),
        type_=postgresql.CITEXT(),
        existing_nullable=False,
        postgresql_using="LOWER(email)::citext",
    )
    op.add_column(
        "users",
        sa.Column("password_changed_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.add_column(
        "refresh_tokens",
        sa.Column("family_id", sa.UUID(), nullable=True),
    )
    op.execute("UPDATE refresh_tokens SET family_id = id WHERE family_id IS NULL")
    op.alter_column("refresh_tokens", "family_id", nullable=False)
    op.create_index(
        "ix_refresh_tokens_family_id",
        "refresh_tokens",
        ["family_id"],
        unique=False,
    )
    op.add_column(
        "refresh_tokens",
        sa.Column("replaced_by_id", sa.UUID(), nullable=True),
    )

    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'refresh_tokens_token_hash_key'
            ) THEN
                ALTER TABLE refresh_tokens
                RENAME CONSTRAINT refresh_tokens_token_hash_key TO uq_refresh_tokens_token_hash;
            END IF;
            IF EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'refresh_tokens_user_id_fkey'
            ) THEN
                ALTER TABLE refresh_tokens
                RENAME CONSTRAINT refresh_tokens_user_id_fkey TO fk_refresh_tokens_user_id_users;
            END IF;
        END $$;
        """
    )


def downgrade() -> None:
    op.drop_column("refresh_tokens", "replaced_by_id")
    op.drop_index("ix_refresh_tokens_family_id", table_name="refresh_tokens")
    op.drop_column("refresh_tokens", "family_id")

    op.drop_column("users", "password_changed_at")
    op.alter_column(
        "users",
        "email",
        existing_type=postgresql.CITEXT(),
        type_=sa.String(length=254),
        existing_nullable=False,
        postgresql_using="email::varchar(254)",
    )

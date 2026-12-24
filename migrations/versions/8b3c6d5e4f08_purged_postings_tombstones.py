"""create purged_postings tombstone table for deleted rejected jobs

Revision ID: 8b3c6d5e4f08
Revises: 7a2b5c4d3e07
Create Date: 2026-12-25 01:48:00.000000

"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "8b3c6d5e4f08"
down_revision: str | Sequence[str] | None = "7a2b5c4d3e07"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "purged_postings",
        sa.Column(
            "source_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("job_sources.id", ondelete="CASCADE"),
            primary_key=True,
            nullable=False,
        ),
        sa.Column(
            "external_id",
            sa.String(length=255),
            primary_key=True,
            nullable=False,
        ),
        sa.Column(
            "purged_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )


def downgrade() -> None:
    op.drop_table("purged_postings")

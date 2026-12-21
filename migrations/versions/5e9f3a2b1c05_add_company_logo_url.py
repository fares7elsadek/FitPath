"""add logo_url to companies

Revision ID: 5e9f3a2b1c05
Revises: 3c7d1a5e8f03
Create Date: 2026-12-22 00:50:00.000000
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "5e9f3a2b1c05"
down_revision: str | Sequence[str] | None = "3c7d1a5e8f03"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("companies", sa.Column("logo_url", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("companies", "logo_url")

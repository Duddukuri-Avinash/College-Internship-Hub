"""Delete persisted GitHub skill-verification records.

Revision ID: 045
Revises: 044
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "045"
down_revision = "044"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(sa.text("DELETE FROM verifications WHERE method = 'github'"))


def downgrade() -> None:
    pass

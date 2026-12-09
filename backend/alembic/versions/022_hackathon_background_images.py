"""Store event-specific hackathon background images.

Revision ID: 022
Revises: 021
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "022"
down_revision = "021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("hackathons", sa.Column("background_image", sa.LargeBinary(), nullable=True))


def downgrade() -> None:
    op.drop_column("hackathons", "background_image")

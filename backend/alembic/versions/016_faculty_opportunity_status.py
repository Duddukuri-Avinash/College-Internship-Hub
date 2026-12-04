"""Persist faculty opportunity draft and publication states.

Revision ID: 016
Revises: 015
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "016"
down_revision = "015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("internships", sa.Column("publication_status", sa.String(length=20), nullable=True))


def downgrade() -> None:
    op.drop_column("internships", "publication_status")

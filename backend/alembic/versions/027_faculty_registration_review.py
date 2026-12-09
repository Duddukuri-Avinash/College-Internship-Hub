"""Persist faculty registration review decisions.

Revision ID: 027
Revises: 026
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "027"
down_revision = "026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("faculty", sa.Column("registration_status", sa.String(length=30), nullable=True))
    op.add_column("faculty", sa.Column("registration_note", sa.String(length=2000), nullable=True))
    op.add_column("faculty", sa.Column("reviewed_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("faculty", "reviewed_at")
    op.drop_column("faculty", "registration_note")
    op.drop_column("faculty", "registration_status")

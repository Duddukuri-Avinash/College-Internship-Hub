"""Restore the student resume filename column.

Revision ID: 015
Revises: 014
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "015"
down_revision = "014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("students", sa.Column("resume_file_name", sa.String(length=255), nullable=True))


def downgrade() -> None:
    op.drop_column("students", "resume_file_name")

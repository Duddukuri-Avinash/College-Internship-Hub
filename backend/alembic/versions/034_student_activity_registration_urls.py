"""Add optional registration URLs to student activities.

Revision ID: 034
Revises: 033
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "034"
down_revision = "033"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "student_activity_posts",
        sa.Column("registration_url", sa.Unicode(length=2048), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("student_activity_posts", "registration_url")

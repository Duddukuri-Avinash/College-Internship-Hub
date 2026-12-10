"""Persist activity interests and per-post contact sharing.

Revision ID: 032
Revises: 031
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "032"
down_revision = "031"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "students",
        sa.Column("activity_interests", sa.Unicode(), nullable=True),
    )
    op.add_column(
        "student_activity_posts",
        sa.Column("share_contact_phone", sa.Boolean(), nullable=False, server_default=sa.text("0")),
    )
    op.add_column(
        "student_activity_posts",
        sa.Column("share_contact_email", sa.Boolean(), nullable=False, server_default=sa.text("0")),
    )


def downgrade() -> None:
    op.drop_column("student_activity_posts", "share_contact_email")
    op.drop_column("student_activity_posts", "share_contact_phone")
    op.drop_column("students", "activity_interests")

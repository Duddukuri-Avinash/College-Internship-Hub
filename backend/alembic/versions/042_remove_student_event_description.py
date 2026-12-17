"""Remove the description field from student-posted contests and events.

Revision ID: 042
Revises: 041
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "042"
down_revision = "041"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_column("student_event_posts", "description")


def downgrade() -> None:
    op.add_column(
        "student_event_posts",
        sa.Column("description", sa.Unicode(length=4000), nullable=True),
    )

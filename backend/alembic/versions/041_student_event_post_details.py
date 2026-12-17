"""Add complete details for student-posted contests and events.

Revision ID: 041
Revises: 040
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "041"
down_revision = "040"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("student_event_posts", sa.Column("description", sa.Unicode(length=4000), nullable=True))
    op.add_column("student_event_posts", sa.Column("rounds", sa.Unicode(length=2000), nullable=True))
    op.add_column("student_event_posts", sa.Column("prizes", sa.Unicode(length=1000), nullable=True))
    op.add_column("student_event_posts", sa.Column("venue", sa.Unicode(length=250), nullable=True))
    op.add_column("student_event_posts", sa.Column("team_size", sa.Unicode(length=100), nullable=True))
    op.add_column("student_event_posts", sa.Column("organizer_name", sa.Unicode(length=180), nullable=True))


def downgrade() -> None:
    op.drop_column("student_event_posts", "organizer_name")
    op.drop_column("student_event_posts", "team_size")
    op.drop_column("student_event_posts", "venue")
    op.drop_column("student_event_posts", "prizes")
    op.drop_column("student_event_posts", "rounds")
    op.drop_column("student_event_posts", "description")

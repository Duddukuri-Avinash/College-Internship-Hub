"""Store student event registration links.

Revision ID: 024
Revises: 023
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "024"
down_revision = "023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "student_event_posts",
        sa.Column("registration_url", sa.String(length=2048), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("student_event_posts", "registration_url")

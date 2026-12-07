"""Add the student profile about summary column.

Revision ID: 019
Revises: 018
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "019"
down_revision = "018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    student_columns = {column["name"] for column in inspector.get_columns("students")}
    if "about" not in student_columns:
        op.add_column("students", sa.Column("about", sa.Text(), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    student_columns = {column["name"] for column in inspector.get_columns("students")}
    if "about" in student_columns:
        op.drop_column("students", "about")

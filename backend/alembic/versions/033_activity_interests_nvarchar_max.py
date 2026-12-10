"""Use NVARCHAR(MAX) for SQL Server activity-interest JSON.

Revision ID: 033
Revises: 032
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "033"
down_revision = "032"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    student_columns = {column["name"]: column["type"] for column in sa.inspect(bind).get_columns("students")}
    if isinstance(student_columns.get("activity_interests"), sa.UnicodeText):
        op.add_column(
            "students",
            sa.Column("activity_interests_nvarchar_max", sa.Unicode(), nullable=True),
        )
        op.execute(
            "UPDATE dbo.students "
            "SET activity_interests_nvarchar_max = CONVERT(nvarchar(max), activity_interests)"
        )
        op.drop_column("students", "activity_interests")
        op.alter_column(
            "students",
            "activity_interests_nvarchar_max",
            new_column_name="activity_interests",
            existing_type=sa.Unicode(),
            existing_nullable=True,
        )


def downgrade() -> None:
    pass

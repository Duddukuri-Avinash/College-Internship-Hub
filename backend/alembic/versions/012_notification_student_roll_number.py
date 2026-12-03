"""Store student roll numbers on notifications.

Revision ID: 012
Revises: 011
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "012"
down_revision = "011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "notifications",
        sa.Column("student_roll_number", sa.String(length=30), nullable=True),
    )
    op.execute("""
        UPDATE n
        SET student_roll_number = s.roll_number
        FROM dbo.notifications AS n
        INNER JOIN dbo.students AS s ON s.user_id = n.user_id
        WHERE n.student_roll_number IS NULL
    """)


def downgrade() -> None:
    op.drop_column("notifications", "student_roll_number")

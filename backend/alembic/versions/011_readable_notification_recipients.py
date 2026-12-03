"""Expose notification recipients with readable student identifiers.

Revision ID: 011
Revises: 010
"""
from __future__ import annotations

from alembic import op

revision = "011"
down_revision = "010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE VIEW dbo.vw_notifications_with_recipient
        AS
        SELECT n.id,
               n.user_id,
               u.role AS recipient_role,
               s.roll_number AS student_roll_number,
               n.type,
               n.category,
               n.title,
               n.message,
               n.link,
               n.is_read,
               n.read_at,
               n.created_at
        FROM dbo.notifications AS n
        LEFT JOIN dbo.users AS u ON u.id = n.user_id
        LEFT JOIN dbo.students AS s ON s.user_id = u.id
    """)


def downgrade() -> None:
    op.execute("DROP VIEW dbo.vw_notifications_with_recipient")

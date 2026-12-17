"""Record student attendance for posted contests.

Revision ID: 038
Revises: 037
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "038"
down_revision = "037"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "student_event_attendance",
        sa.Column("post_id", sa.Integer(), nullable=False),
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.Column("marked_by_user_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.ForeignKeyConstraint(
            ["post_id"],
            ["student_event_posts.id"],
            name="fk_student_event_attendance_post_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["students.id"],
            name="fk_student_event_attendance_student_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["marked_by_user_id"],
            ["users.id"],
            name="fk_student_event_attendance_marked_by_user_id",
        ),
        sa.PrimaryKeyConstraint("post_id", "student_id", name="pk_student_event_attendance"),
    )
    op.create_index(
        "ix_student_event_attendance_student_id",
        "student_event_attendance",
        ["student_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_student_event_attendance_student_id", table_name="student_event_attendance")
    op.drop_table("student_event_attendance")

"""Add event dates, interest tracking, and attendance records.

Revision ID: 037
Revises: 036
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "037"
down_revision = "036"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "student_event_posts",
        sa.Column("event_date", sa.Date(), nullable=True),
    )
    op.create_index(
        "ix_student_event_posts_type_event_date",
        "student_event_posts",
        ["type", "event_date"],
    )

    op.create_table(
        "hackathon_interests",
        sa.Column("hackathon_id", sa.Integer(), nullable=False),
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.ForeignKeyConstraint(
            ["hackathon_id"],
            ["hackathons.id"],
            name="fk_hackathon_interests_hackathon_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["students.id"],
            name="fk_hackathon_interests_student_id",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("hackathon_id", "student_id", name="pk_hackathon_interests"),
    )
    op.create_index("ix_hackathon_interests_student_id", "hackathon_interests", ["student_id"])

    op.create_table(
        "student_activity_attendance",
        sa.Column("post_id", sa.Integer(), nullable=False),
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.Column("marked_by_user_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.ForeignKeyConstraint(
            ["post_id"],
            ["student_activity_posts.id"],
            name="fk_student_activity_attendance_post_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["students.id"],
            name="fk_student_activity_attendance_student_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["marked_by_user_id"],
            ["users.id"],
            name="fk_student_activity_attendance_marked_by_user_id",
        ),
        sa.PrimaryKeyConstraint("post_id", "student_id", name="pk_student_activity_attendance"),
    )
    op.create_index("ix_student_activity_attendance_student_id", "student_activity_attendance", ["student_id"])

    op.create_table(
        "hackathon_attendance",
        sa.Column("hackathon_id", sa.Integer(), nullable=False),
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.Column("marked_by_user_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.ForeignKeyConstraint(
            ["hackathon_id"],
            ["hackathons.id"],
            name="fk_hackathon_attendance_hackathon_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["students.id"],
            name="fk_hackathon_attendance_student_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["marked_by_user_id"],
            ["users.id"],
            name="fk_hackathon_attendance_marked_by_user_id",
        ),
        sa.PrimaryKeyConstraint("hackathon_id", "student_id", name="pk_hackathon_attendance"),
    )
    op.create_index("ix_hackathon_attendance_student_id", "hackathon_attendance", ["student_id"])


def downgrade() -> None:
    op.drop_index("ix_hackathon_attendance_student_id", table_name="hackathon_attendance")
    op.drop_table("hackathon_attendance")
    op.drop_index("ix_student_activity_attendance_student_id", table_name="student_activity_attendance")
    op.drop_table("student_activity_attendance")
    op.drop_index("ix_hackathon_interests_student_id", table_name="hackathon_interests")
    op.drop_table("hackathon_interests")
    op.drop_index("ix_student_event_posts_type_event_date", table_name="student_event_posts")
    op.drop_column("student_event_posts", "event_date")

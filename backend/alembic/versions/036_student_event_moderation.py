"""Add reports and moderation visibility for student events and contests.

Revision ID: 036
Revises: 035
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "036"
down_revision = "035"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "student_event_posts",
        sa.Column("is_hidden", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_table(
        "student_event_reports",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("post_id", sa.Integer(), nullable=False),
        sa.Column("reporter_student_id", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(length=40), nullable=False),
        sa.Column("details", sa.Unicode(length=1000), nullable=False, server_default=""),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="Pending"),
        sa.Column("decision", sa.String(length=20), nullable=True),
        sa.Column("review_note", sa.Unicode(length=1000), nullable=True),
        sa.Column("reviewed_by_user_id", sa.Integer(), nullable=True),
        sa.Column("reported_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.Column("reviewed_at", sa.DateTime(), nullable=True),
        sa.CheckConstraint(
            "reason IN ('Spam', 'Inappropriate content', 'Misleading information', 'Other')",
            name="ck_student_event_reports_reason",
        ),
        sa.CheckConstraint("status IN ('Pending', 'Resolved')", name="ck_student_event_reports_status"),
        sa.CheckConstraint("decision IS NULL OR decision IN ('Dismissed', 'Removed')", name="ck_student_event_reports_decision"),
        sa.ForeignKeyConstraint(
            ["post_id"],
            ["student_event_posts.id"],
            name="fk_student_event_reports_post_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["reporter_student_id"],
            ["students.id"],
            name="fk_student_event_reports_reporter_student_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["reviewed_by_user_id"],
            ["users.id"],
            name="fk_student_event_reports_reviewed_by_user_id",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_student_event_reports"),
        sa.UniqueConstraint("post_id", "reporter_student_id", name="uq_student_event_reports_post_reporter"),
    )
    op.create_index(
        "ix_student_event_reports_status_reported_at",
        "student_event_reports",
        ["status", "reported_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_student_event_reports_status_reported_at", table_name="student_event_reports")
    op.drop_table("student_event_reports")
    op.drop_column("student_event_posts", "is_hidden")

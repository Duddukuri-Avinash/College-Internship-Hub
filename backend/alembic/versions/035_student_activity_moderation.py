"""Add persistent reports and moderation decisions for student activities.

Revision ID: 035
Revises: 034
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "035"
down_revision = "034"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "student_activity_posts",
        sa.Column("is_hidden", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_table(
        "student_activity_reports",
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
            name="ck_student_activity_reports_reason",
        ),
        sa.CheckConstraint("status IN ('Pending', 'Resolved')", name="ck_student_activity_reports_status"),
        sa.CheckConstraint("decision IS NULL OR decision IN ('Dismissed', 'Removed')", name="ck_student_activity_reports_decision"),
        sa.ForeignKeyConstraint(
            ["post_id"],
            ["student_activity_posts.id"],
            name="fk_student_activity_reports_post_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["reporter_student_id"],
            ["students.id"],
            name="fk_student_activity_reports_reporter_student_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["reviewed_by_user_id"],
            ["users.id"],
            name="fk_student_activity_reports_reviewed_by_user_id",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_student_activity_reports"),
        sa.UniqueConstraint("post_id", "reporter_student_id", name="uq_student_activity_reports_post_reporter"),
    )
    op.create_index(
        "ix_student_activity_reports_status_reported_at",
        "student_activity_reports",
        ["status", "reported_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_student_activity_reports_status_reported_at", table_name="student_activity_reports")
    op.drop_table("student_activity_reports")
    op.drop_column("student_activity_posts", "is_hidden")

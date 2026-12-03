"""Add missing request and announcement tracking records.

Revision ID: 014
Revises: 013
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "014"
down_revision = "013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("announcements", sa.Column("created_by_admin_id", sa.Integer(), nullable=True))
    op.add_column(
        "announcements",
        sa.Column("target_role", sa.String(length=20), nullable=False, server_default="Everyone"),
    )
    op.add_column("announcements", sa.Column("target_branches", sa.JSON(), nullable=True))
    op.add_column("announcements", sa.Column("target_years", sa.JSON(), nullable=True))
    op.add_column("announcements", sa.Column("link", sa.String(length=500), nullable=True))
    op.add_column("announcements", sa.Column("deadline", sa.Date(), nullable=True))
    op.create_foreign_key(
        "fk_announcements_created_by_admin_id_admins",
        "announcements",
        "admins",
        ["created_by_admin_id"],
        ["id"],
    )

    op.create_table(
        "announcement_deliveries",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("announcement_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("notification_id", sa.Integer(), nullable=True),
        sa.Column("email_status", sa.String(length=20), nullable=False, server_default="skipped"),
        sa.Column("email_sent_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.ForeignKeyConstraint(["announcement_id"], ["announcements.id"]),
        sa.ForeignKeyConstraint(["notification_id"], ["notifications.id"]),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("announcement_id", "user_id", name="uq_announcement_delivery_recipient"),
        sa.CheckConstraint(
            "email_status IN ('sent', 'failed', 'skipped')",
            name="ck_announcement_deliveries_email_status",
        ),
    )
    op.create_index(
        "ix_announcement_deliveries_announcement_id",
        "announcement_deliveries",
        ["announcement_id"],
    )
    op.create_index(
        "ix_announcement_deliveries_notification_id",
        "announcement_deliveries",
        ["notification_id"],
    )

    op.create_table(
        "student_requests",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.Column("assigned_faculty_id", sa.Integer(), nullable=True),
        sa.Column("request_type", sa.String(length=50), nullable=False),
        sa.Column("subject", sa.String(length=200), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="New"),
        sa.Column("decision", sa.String(length=20), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.Column("resolved_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["assigned_faculty_id"], ["faculty.id"]),
        sa.ForeignKeyConstraint(["student_id"], ["students.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_student_requests_student_id", "student_requests", ["student_id"])
    op.create_index("ix_student_requests_assigned_faculty_id", "student_requests", ["assigned_faculty_id"])
    op.create_index("ix_student_requests_status", "student_requests", ["status"])

    op.create_table(
        "student_request_messages",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("request_id", sa.Integer(), nullable=False),
        sa.Column("author_user_id", sa.Integer(), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.ForeignKeyConstraint(["author_user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["request_id"], ["student_requests.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_student_request_messages_request_id",
        "student_request_messages",
        ["request_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_student_request_messages_request_id", table_name="student_request_messages")
    op.drop_table("student_request_messages")
    op.drop_index("ix_student_requests_status", table_name="student_requests")
    op.drop_index("ix_student_requests_assigned_faculty_id", table_name="student_requests")
    op.drop_index("ix_student_requests_student_id", table_name="student_requests")
    op.drop_table("student_requests")
    op.drop_index("ix_announcement_deliveries_notification_id", table_name="announcement_deliveries")
    op.drop_index("ix_announcement_deliveries_announcement_id", table_name="announcement_deliveries")
    op.drop_table("announcement_deliveries")
    op.drop_constraint("fk_announcements_created_by_admin_id_admins", "announcements", type_="foreignkey")
    op.drop_column("announcements", "deadline")
    op.drop_column("announcements", "link")
    op.drop_column("announcements", "target_years")
    op.drop_column("announcements", "target_branches")
    op.drop_column("announcements", "target_role")
    op.drop_column("announcements", "created_by_admin_id")

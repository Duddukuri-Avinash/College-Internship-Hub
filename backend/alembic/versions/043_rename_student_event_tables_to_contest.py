"""Rename student event post tables to contest table names.

Revision ID: 043
Revises: 042
"""
from __future__ import annotations

from alembic import op


revision = "043"
down_revision = "042"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for old_name, new_name in (
        ("student_event_attendance", "student_contest_attendance"),
        ("student_event_reports", "student_contest_reports"),
        ("student_event_post_branches", "student_contest_post_branches"),
        ("student_event_posts", "student_contest_posts"),
    ):
        op.execute(f"EXEC sp_rename N'dbo.{old_name}', N'{new_name}'")


def downgrade() -> None:
    for old_name, new_name in (
        ("student_contest_posts", "student_event_posts"),
        ("student_contest_post_branches", "student_event_post_branches"),
        ("student_contest_reports", "student_event_reports"),
        ("student_contest_attendance", "student_event_attendance"),
    ):
        op.execute(f"EXEC sp_rename N'dbo.{old_name}', N'{new_name}'")

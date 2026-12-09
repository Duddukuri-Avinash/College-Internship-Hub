"""Add student-posted contests and events.

Revision ID: 023
Revises: 022
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "023"
down_revision = "022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "student_event_posts",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("created_by_student_id", sa.Integer(), nullable=False),
        sa.Column("type", sa.String(length=20), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("poster_image", sa.LargeBinary(), nullable=False),
        sa.Column("poster_mime_type", sa.String(length=30), nullable=False),
        sa.Column("other_colleges_can_participate", sa.Boolean(), nullable=False, server_default=sa.text("0")),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.CheckConstraint("type IN ('contest', 'event')", name="ck_student_event_posts_type"),
        sa.ForeignKeyConstraint(
            ["created_by_student_id"],
            ["students.id"],
            name="fk_student_event_posts_created_by_student_id_students",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_student_event_posts"),
    )
    op.create_index(
        "ix_student_event_posts_type_created",
        "student_event_posts",
        ["type", "created_at"],
    )
    op.create_table(
        "student_event_post_branches",
        sa.Column("post_id", sa.Integer(), nullable=False),
        sa.Column("branch_code", sa.String(length=20), nullable=False),
        sa.ForeignKeyConstraint(
            ["post_id"],
            ["student_event_posts.id"],
            name="fk_student_event_post_branches_post_id_student_event_posts",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("post_id", "branch_code", name="pk_student_event_post_branches"),
    )


def downgrade() -> None:
    op.drop_table("student_event_post_branches")
    op.drop_index("ix_student_event_posts_type_created", table_name="student_event_posts")
    op.drop_table("student_event_posts")

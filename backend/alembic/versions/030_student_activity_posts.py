"""Add student-created activity posts and interest tracking.

Revision ID: 030
Revises: 029
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "030"
down_revision = "029"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "student_activity_posts",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("created_by_student_id", sa.Integer(), nullable=False),
        sa.Column("category", sa.String(length=20), nullable=False),
        sa.Column("activity_name", sa.String(length=80), nullable=False),
        sa.Column("title", sa.String(length=180), nullable=False),
        sa.Column("post_type", sa.String(length=20), nullable=False),
        sa.Column("description", sa.Unicode(length=2000), nullable=False),
        sa.Column("starts_at", sa.DateTime(), nullable=False),
        sa.Column("venue", sa.String(length=250), nullable=False),
        sa.Column("poster_image", sa.LargeBinary(), nullable=True),
        sa.Column("poster_mime_type", sa.String(length=30), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.CheckConstraint("category IN ('sports', 'cultural')", name="ck_student_activity_posts_category"),
        sa.CheckConstraint("post_type IN ('scheduled', 'casual')", name="ck_student_activity_posts_post_type"),
        sa.ForeignKeyConstraint(
            ["created_by_student_id"],
            ["students.id"],
            name="fk_student_activity_posts_created_by_student_id_students",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_student_activity_posts"),
    )
    op.create_index(
        "ix_student_activity_posts_category_starts_at",
        "student_activity_posts",
        ["category", "starts_at"],
    )
    op.create_index(
        "ix_student_activity_posts_created_by_student_id",
        "student_activity_posts",
        ["created_by_student_id"],
    )
    op.create_table(
        "student_activity_interests",
        sa.Column("post_id", sa.Integer(), nullable=False),
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.ForeignKeyConstraint(
            ["post_id"],
            ["student_activity_posts.id"],
            name="fk_student_activity_interests_post_id_student_activity_posts",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["students.id"],
            name="fk_student_activity_interests_student_id_students",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("post_id", "student_id", name="pk_student_activity_interests"),
    )
    op.create_index(
        "ix_student_activity_interests_student_id",
        "student_activity_interests",
        ["student_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_student_activity_interests_student_id", table_name="student_activity_interests")
    op.drop_table("student_activity_interests")
    op.drop_index("ix_student_activity_posts_created_by_student_id", table_name="student_activity_posts")
    op.drop_index("ix_student_activity_posts_category_starts_at", table_name="student_activity_posts")
    op.drop_table("student_activity_posts")

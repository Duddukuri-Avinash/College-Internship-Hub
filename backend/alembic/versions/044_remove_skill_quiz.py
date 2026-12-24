"""Remove the skill quiz feature and its stored data.

Revision ID: 044
Revises: 043
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "044"
down_revision = "043"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("DELETE FROM verifications WHERE method = 'quiz'")
    op.drop_index("ix_skill_quiz_attempts_skill", table_name="skill_quiz_attempts")
    op.drop_index("ix_skill_quiz_attempts_user_id", table_name="skill_quiz_attempts")
    op.drop_table("skill_quiz_cooldowns")
    op.drop_table("skill_quiz_attempts")
    op.drop_index("ix_skill_question_banks_skill", table_name="skill_question_banks")
    op.drop_table("skill_question_banks")


def downgrade() -> None:
    op.create_table(
        "skill_question_banks",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("skill", sa.String(length=120), nullable=False, unique=True),
        sa.Column("questions", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("source", sa.String(length=20), nullable=False),
    )
    op.create_index("ix_skill_question_banks_skill", "skill_question_banks", ["skill"])
    op.create_table(
        "skill_quiz_attempts",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("skill", sa.String(length=120), nullable=False),
        sa.Column("answer_key", sa.JSON(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("tab_leaves", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("submitted_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_skill_quiz_attempts_user_id", "skill_quiz_attempts", ["user_id"])
    op.create_index("ix_skill_quiz_attempts_skill", "skill_quiz_attempts", ["skill"])
    op.create_table(
        "skill_quiz_cooldowns",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("skill", sa.String(length=120), nullable=False),
        sa.Column("failed_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("user_id", "skill", name="uq_quiz_cooldown_user_skill"),
    )

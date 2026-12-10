"""Persist student roadmap skill completions.

Revision ID: 031
Revises: 030
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "031"
down_revision = "030"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "student_roadmap_completions",
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.Column("skill_name", sa.Unicode(length=120), nullable=False),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["students.id"],
            name="fk_student_roadmap_completions_student_id_students",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("student_id", "skill_name", name="pk_student_roadmap_completions"),
    )


def downgrade() -> None:
    op.drop_table("student_roadmap_completions")

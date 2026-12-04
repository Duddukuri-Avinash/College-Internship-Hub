"""Persist student ownership and eligibility for self-found internships.

Revision ID: 010
Revises: 009
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "010"
down_revision = "009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("internships", sa.Column("eligibility", sa.Text(), nullable=True))
    op.add_column("internships", sa.Column("created_by_student_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_internships_created_by_student_id_students",
        "internships",
        "students",
        ["created_by_student_id"],
        ["id"],
    )
    op.create_index(
        "ix_internships_created_by_student_id",
        "internships",
        ["created_by_student_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_internships_created_by_student_id", table_name="internships")
    op.drop_constraint(
        "fk_internships_created_by_student_id_students",
        "internships",
        type_="foreignkey",
    )
    op.drop_column("internships", "created_by_student_id")
    op.drop_column("internships", "eligibility")

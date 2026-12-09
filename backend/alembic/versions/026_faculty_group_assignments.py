"""Persist faculty section and year-group assignments.

Revision ID: 026
Revises: 025
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "026"
down_revision = "025"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "faculty_group_assignments",
        sa.Column("faculty_id", sa.Integer(), nullable=False),
        sa.Column("branch_code", sa.String(length=20), nullable=False),
        sa.Column("year", sa.Integer(), nullable=False),
        sa.Column("section_name", sa.String(length=10), nullable=False),
        sa.ForeignKeyConstraint(
            ["faculty_id"],
            ["faculty.id"],
            name="fk_faculty_group_assignments_faculty_id",
        ),
        sa.PrimaryKeyConstraint(
            "faculty_id",
            "branch_code",
            "year",
            "section_name",
            name="pk_faculty_group_assignments",
        ),
        sa.CheckConstraint("year IN (1, 2, 3, 4)", name="ck_faculty_group_assignments_year"),
        sa.CheckConstraint("LEN(LTRIM(RTRIM(section_name))) > 0", name="ck_faculty_group_assignments_section"),
    )


def downgrade() -> None:
    op.drop_table("faculty_group_assignments")

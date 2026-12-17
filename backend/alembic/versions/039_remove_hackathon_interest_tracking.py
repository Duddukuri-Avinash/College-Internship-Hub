"""Remove Hackathon interest tracking.

Revision ID: 039
Revises: 038
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "039"
down_revision = "038"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_index("ix_hackathon_interests_student_id", table_name="hackathon_interests")
    op.drop_table("hackathon_interests")


def downgrade() -> None:
    op.create_table(
        "hackathon_interests",
        sa.Column("hackathon_id", sa.Integer(), nullable=False),
        sa.Column("student_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.ForeignKeyConstraint(
            ["hackathon_id"],
            ["hackathons.id"],
            name="fk_hackathon_interests_hackathon_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["student_id"],
            ["students.id"],
            name="fk_hackathon_interests_student_id",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("hackathon_id", "student_id", name="pk_hackathon_interests"),
    )
    op.create_index(
        "ix_hackathon_interests_student_id",
        "hackathon_interests",
        ["student_id"],
    )

"""Track outside-college Hackathon attendees.

Revision ID: 040
Revises: 039
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "040"
down_revision = "039"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hackathon_external_attendance",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("hackathon_id", sa.Integer(), nullable=False),
        sa.Column("full_name", sa.NVARCHAR(200), nullable=False),
        sa.Column("college_name", sa.NVARCHAR(300), nullable=False),
        sa.Column("department", sa.NVARCHAR(200), nullable=True),
        sa.Column("year_of_study", sa.NVARCHAR(50), nullable=True),
        sa.Column("team_name", sa.NVARCHAR(200), nullable=True),
        sa.Column("marked_by_user_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.ForeignKeyConstraint(
            ["hackathon_id"],
            ["hackathons.id"],
            name="fk_hackathon_external_attendance_hackathon_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["marked_by_user_id"],
            ["users.id"],
            name="fk_hackathon_external_attendance_marked_by_user_id",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_hackathon_external_attendance"),
    )
    op.create_index(
        "ix_hackathon_external_attendance_hackathon_college",
        "hackathon_external_attendance",
        ["hackathon_id", "college_name"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_hackathon_external_attendance_hackathon_college",
        table_name="hackathon_external_attendance",
    )
    op.drop_table("hackathon_external_attendance")

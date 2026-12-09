"""Add faculty-posted hackathons.

Revision ID: 021
Revises: 020
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "021"
down_revision = "020"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hackathons",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("created_by_faculty_id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("organizer", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("event_date", sa.Date(), nullable=False),
        sa.Column("registration_deadline", sa.Date(), nullable=False),
        sa.Column("venue", sa.String(length=300), nullable=False),
        sa.Column("format", sa.String(length=20), nullable=False, server_default="On-site"),
        sa.Column("audience", sa.Text(), nullable=False, server_default=""),
        sa.Column("cash_prize", sa.Integer(), nullable=True),
        sa.Column("grant_details", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("support_details", sa.String(length=1000), nullable=False, server_default=""),
        sa.Column("max_team_size", sa.Integer(), nullable=True),
        sa.Column("registration_fee", sa.Integer(), nullable=True),
        sa.Column("expo_fee", sa.Integer(), nullable=True),
        sa.Column("registration_url", sa.String(length=1000), nullable=False, server_default=""),
        sa.Column("problem_statements_url", sa.String(length=1000), nullable=False, server_default=""),
        sa.Column("event_website_url", sa.String(length=1000), nullable=False, server_default=""),
        sa.Column("contact_phone", sa.String(length=40), nullable=False, server_default=""),
        sa.Column("contact_email", sa.String(length=254), nullable=False, server_default=""),
        sa.Column("call_to_action", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("publication_status", sa.String(length=20), nullable=False, server_default="Draft"),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.ForeignKeyConstraint(
            ["created_by_faculty_id"],
            ["faculty.id"],
            name="fk_hackathons_created_by_faculty_id_faculty",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_hackathons"),
    )
    op.create_index(
        "ix_hackathons_status_event_date",
        "hackathons",
        ["publication_status", "event_date"],
    )
    op.create_index(
        "ix_hackathons_created_by_faculty_id",
        "hackathons",
        ["created_by_faculty_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_hackathons_created_by_faculty_id", table_name="hackathons")
    op.drop_index("ix_hackathons_status_event_date", table_name="hackathons")
    op.drop_table("hackathons")

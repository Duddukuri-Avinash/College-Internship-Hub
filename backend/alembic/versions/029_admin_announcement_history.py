"""Persist admin announcement history.

Revision ID: 029
Revises: 028
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "029"
down_revision = "028"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "admin_announcement_history",
        sa.Column("id", sa.Integer(), sa.Identity(), nullable=False),
        sa.Column("created_by_user_id", sa.Integer(), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("message", sa.UnicodeText(), nullable=False),
        sa.Column("link", sa.String(length=500), nullable=True),
        sa.Column("audience", sa.String(length=1000), nullable=False),
        sa.Column("dedupe_key", sa.String(length=160), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("recipients", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("in_app_saved", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("emails_sent", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("emails_failed", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name="fk_admin_announcement_history_created_by_user_id",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_admin_announcement_history"),
        sa.UniqueConstraint("dedupe_key", name="uq_admin_announcement_history_dedupe_key"),
    )


def downgrade() -> None:
    op.drop_table("admin_announcement_history")

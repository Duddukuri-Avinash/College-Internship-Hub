"""Persist admin-managed platform configuration.

Revision ID: 028
Revises: 027
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "028"
down_revision = "027"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "admin_config",
        sa.Column("config_key", sa.String(length=50), nullable=False),
        sa.Column("config_value", sa.UnicodeText(), nullable=False),
        sa.Column("updated_by_user_id", sa.Integer(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["updated_by_user_id"],
            ["users.id"],
            name="fk_admin_config_updated_by_user_id",
        ),
        sa.PrimaryKeyConstraint("config_key", name="pk_admin_config"),
    )


def downgrade() -> None:
    op.drop_table("admin_config")

"""Persist built-in role permissions.

Revision ID: 020
Revises: 019
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "020"
down_revision = "019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "role_permissions",
        sa.Column("role_name", sa.String(length=20), nullable=False),
        sa.Column("permission_key", sa.String(length=30), nullable=False),
        sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default=sa.text("0")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("GETUTCDATE()")),
        sa.PrimaryKeyConstraint("role_name", "permission_key", name="pk_role_permissions"),
        sa.CheckConstraint("role_name IN ('faculty', 'student')", name="ck_role_permissions_role_name"),
        sa.CheckConstraint(
            "permission_key IN ('verify', 'post', 'announce', 'export', 'manage')",
            name="ck_role_permissions_permission_key",
        ),
    )


def downgrade() -> None:
    op.drop_table("role_permissions")

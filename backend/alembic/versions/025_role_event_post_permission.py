"""Add a permission for student event posts and limit ineffective grants.

Revision ID: 025
Revises: 024
"""
from __future__ import annotations

from alembic import op


revision = "025"
down_revision = "024"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint(
        "ck_role_permissions_permission_key",
        "role_permissions",
        type_="check",
    )
    op.execute("DELETE FROM role_permissions WHERE permission_key = 'manage'")
    op.execute(
        """
        UPDATE role_permissions
        SET is_enabled = 0
        WHERE role_name = 'student'
          AND permission_key IN ('verify', 'post', 'announce', 'export')
        """
    )
    op.create_check_constraint(
        "ck_role_permissions_permission_key",
        "role_permissions",
        "permission_key IN ('verify', 'post', 'announce', 'export', 'post_events')",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_role_permissions_permission_key",
        "role_permissions",
        type_="check",
    )
    op.execute("DELETE FROM role_permissions WHERE permission_key = 'post_events'")
    op.create_check_constraint(
        "ck_role_permissions_permission_key",
        "role_permissions",
        "permission_key IN ('verify', 'post', 'announce', 'export', 'manage')",
    )

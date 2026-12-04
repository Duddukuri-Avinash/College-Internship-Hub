"""Remove derived student profile scores.

Revision ID: 013
Revises: 012
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "013"
down_revision = "012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for column in ("profile_completion", "readiness_score"):
        op.execute(
            f"""
            DECLARE @constraint_name sysname;
            DECLARE @sql nvarchar(max);
            SELECT @constraint_name = dc.name
            FROM sys.default_constraints AS dc
            INNER JOIN sys.columns AS c
                ON c.default_object_id = dc.object_id
            INNER JOIN sys.tables AS t
                ON t.object_id = c.object_id
            WHERE t.name = N'students' AND c.name = N'{column}';
            IF @constraint_name IS NOT NULL
            BEGIN
                SET @sql = N'ALTER TABLE dbo.students DROP CONSTRAINT ' + QUOTENAME(@constraint_name);
                EXEC sys.sp_executesql @sql;
            END;
            """
        )
    op.drop_column("students", "profile_completion")
    op.drop_column("students", "readiness_score")


def downgrade() -> None:
    op.add_column(
        "students",
        sa.Column("readiness_score", sa.Integer(), nullable=False, server_default=sa.text("0")),
    )
    op.add_column(
        "students",
        sa.Column("profile_completion", sa.Integer(), nullable=False, server_default=sa.text("0")),
    )

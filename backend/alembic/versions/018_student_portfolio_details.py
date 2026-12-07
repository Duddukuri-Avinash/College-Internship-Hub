"""Add persisted student portfolio details.

Revision ID: 018
Revises: 017
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "018"
down_revision = "017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    student_columns = {column["name"] for column in inspector.get_columns("students")}
    if "about" not in student_columns:
        op.add_column("students", sa.Column("about", sa.Text(), nullable=True))
    op.add_column("students", sa.Column("portfolio_semesters", sa.JSON(), nullable=False, server_default=sa.text("'[]'")))
    op.add_column("students", sa.Column("portfolio_education", sa.JSON(), nullable=False, server_default=sa.text("'[]'")))
    op.add_column("students", sa.Column("portfolio_projects", sa.JSON(), nullable=False, server_default=sa.text("'[]'")))
    op.add_column("students", sa.Column("portfolio_achievements", sa.JSON(), nullable=False, server_default=sa.text("'[]'")))

    op.execute("ALTER TABLE dbo.students DROP CONSTRAINT IF EXISTS DF_students_portfolio_semesters")
    op.execute("ALTER TABLE dbo.students DROP CONSTRAINT IF EXISTS DF_students_portfolio_education")
    op.execute("ALTER TABLE dbo.students DROP CONSTRAINT IF EXISTS DF_students_portfolio_projects")
    op.execute("ALTER TABLE dbo.students DROP CONSTRAINT IF EXISTS DF_students_portfolio_achievements")


def downgrade() -> None:
    op.drop_column("students", "portfolio_achievements")
    op.drop_column("students", "portfolio_projects")
    op.drop_column("students", "portfolio_education")
    op.drop_column("students", "portfolio_semesters")

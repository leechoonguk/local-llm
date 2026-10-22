"""add library holding derived table

One row per (ISBN, branch) the union holds a copy of, with the edition's
title lent beside it - rebuilt nightly by `derive_library_tables` off the
holdings and title ledgers. The agent reads it as the `holding` entity.

Revision ID: 349
Revises: 348
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "349"
down_revision: str | Sequence[str] | None = "348"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """The derived table: one row per (ISBN, branch), the key unique, the branch indexed."""
    op.create_table(
        "library_holding",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("isbn", sa.String(length=32), nullable=False),
        sa.Column("branch_code", sa.String(length=32), nullable=False),
        sa.Column("branch_name", sa.String(length=120), nullable=True),
        sa.Column("call_number", sa.String(length=120), nullable=True),
        sa.Column("title", sa.Text(), nullable=True),
        sa.Column("copy_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("available_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("created_by", sa.String(length=80), nullable=True),
        sa.Column("updated_by", sa.String(length=80), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("isbn", "branch_code", name="uq_library_holding_natural_key"),
    )
    op.create_index(
        "ix_library_holding_branch_code", "library_holding", ["branch_code"], unique=False
    )
    op.create_index(op.f("ix_library_holding_isbn"), "library_holding", ["isbn"], unique=False)


def downgrade() -> None:
    """Drop the library_holding table."""
    op.drop_index(op.f("ix_library_holding_isbn"), table_name="library_holding")
    op.drop_index("ix_library_holding_branch_code", table_name="library_holding")
    op.drop_table("library_holding")

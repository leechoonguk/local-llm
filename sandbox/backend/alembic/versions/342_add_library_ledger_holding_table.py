"""add library ledger holding table

Revision ID: 342
Revises: 341

지점별 소장 원장 - our own copy of `search-library-holding`: one row per
(ISBN, branch), the ISBN indexed for the derivation's lookups.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "342"
down_revision: str | Sequence[str] | None = "341"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """The ledger: one row per (ISBN, branch), the pair unique."""
    op.create_table(
        "library_ledger_holding",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("isbn", sa.String(length=32), nullable=False),
        sa.Column("branch_code", sa.String(length=32), nullable=False),
        sa.Column("branch_name", sa.String(length=120), nullable=True),
        sa.Column("call_number", sa.String(length=120), nullable=True),
        sa.Column("copy_count", sa.Integer(), nullable=True),
        sa.Column("available_count", sa.Integer(), nullable=True),
        sa.Column("source_updated_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.UniqueConstraint("isbn", "branch_code", name="uq_library_ledger_holding_natural_key"),
    )
    op.create_index(
        op.f("ix_library_ledger_holding_isbn"), "library_ledger_holding", ["isbn"], unique=False
    )


def downgrade() -> None:
    """Drop the library ledger holding table."""
    op.drop_index(op.f("ix_library_ledger_holding_isbn"), table_name="library_ledger_holding")
    op.drop_table("library_ledger_holding")

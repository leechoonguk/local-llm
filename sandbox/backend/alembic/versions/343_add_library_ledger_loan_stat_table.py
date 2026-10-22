"""add library ledger loan stat table

Revision ID: 343
Revises: 342

월별 대출 통계 원장 - our own copy of `search-library-loan-stat`: one row per
(ISBN, month) the union counted.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "343"
down_revision: str | Sequence[str] | None = "342"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """The ledger: one row per (ISBN, month), the pair unique."""
    op.create_table(
        "library_ledger_loan_stat",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("isbn", sa.String(length=32), nullable=False),
        sa.Column("period", sa.String(length=8), nullable=False),
        sa.Column("loan_count", sa.Integer(), nullable=True),
        sa.Column("reservation_count", sa.Integer(), nullable=True),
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
        sa.UniqueConstraint("isbn", "period", name="uq_library_ledger_loan_stat_natural_key"),
    )
    op.create_index(
        op.f("ix_library_ledger_loan_stat_isbn"), "library_ledger_loan_stat", ["isbn"], unique=False
    )


def downgrade() -> None:
    """Drop the library ledger loan stat table."""
    op.drop_index(op.f("ix_library_ledger_loan_stat_isbn"), table_name="library_ledger_loan_stat")
    op.drop_table("library_ledger_loan_stat")

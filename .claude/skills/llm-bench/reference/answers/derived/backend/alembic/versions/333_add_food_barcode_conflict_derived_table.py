"""add food barcode conflict derived table

One row per 유통바코드 that the C005 registry publishes under more than one
품목제조보고번호, rebuilt nightly by the derive job off that one ledger. The
barcode key resolves to a product everywhere in this repository; these are the
barcodes for which that resolution has no single answer.

The table is a residue and may legitimately be empty — `rebuild` passes no
floor for that reason.

Revision ID: 333
Revises: 332
Create Date: 2026-09-24 18:29:04.155533

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "333"
down_revision: str | Sequence[str] | None = "332"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """The derived table: one row per barcode, the barcode unique and indexed."""
    op.create_table(
        "food_barcode_conflict",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("barcode_no", sa.String(length=32), nullable=False),
        sa.Column("item_report_count", sa.Integer(), nullable=False),
        sa.Column("item_report_nos", sa.Text(), nullable=False),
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
        sa.UniqueConstraint("barcode_no", name="uq_food_barcode_conflict_natural_key"),
    )
    op.create_index(
        op.f("ix_food_barcode_conflict_barcode_no"),
        "food_barcode_conflict",
        ["barcode_no"],
        unique=False,
    )


def downgrade() -> None:
    """Drop the derived table; nothing else reads it."""
    op.drop_index(op.f("ix_food_barcode_conflict_barcode_no"), table_name="food_barcode_conflict")
    op.drop_table("food_barcode_conflict")

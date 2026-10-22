"""add fleet ledger parking lot table

Revision ID: 19
Revises: 18
Create Date: 2026-10-23 05:18:56.218663

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "19"
down_revision: str | Sequence[str] | None = "18"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "fleet_ledger_parking_lot",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("parking_lot_code", sa.String(length=14), nullable=False),
        sa.Column("parking_lot_name", sa.Text(), nullable=True),
        sa.Column("address", sa.Text(), nullable=True),
        sa.Column("parking_kind", sa.String(length=12), nullable=True),
        sa.Column("total_slot_count", sa.Integer(), nullable=True),
        sa.Column("charge_info", sa.Text(), nullable=True),
        sa.Column("operator_name", sa.Text(), nullable=True),
        sa.Column("last_updated_date", sa.String(length=8), nullable=True),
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
        sa.UniqueConstraint("parking_lot_code", name="uq_fleet_ledger_parking_lot_natural_key"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table("fleet_ledger_parking_lot")

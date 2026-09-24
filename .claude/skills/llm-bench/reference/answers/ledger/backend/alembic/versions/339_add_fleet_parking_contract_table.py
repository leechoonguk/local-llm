"""add fleet parking contract table

The table people edit beside the parking lot ledger: one monthly contract the
fleet holds at a lot. `parking_lot_code` names a ledger row without a foreign
key - the ledger is replaced whole every night and must not take a signed
contract with it.

Revision ID: 339
Revises: 338
Create Date: 2026-09-24 19:09:21.768526

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "339"
down_revision: str | Sequence[str] | None = "338"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """The contract table, its lot code indexed for the per-lot lookup."""
    op.create_table(
        "fleet_parking_contract",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("parking_lot_code", sa.String(length=32), nullable=False),
        sa.Column("holder_name", sa.String(length=80), nullable=False),
        sa.Column("monthly_fee", sa.Integer(), nullable=False),
        sa.Column("active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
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
        sa.CheckConstraint("monthly_fee >= 0", name="ck_fleet_parking_contract_monthly_fee"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_fleet_parking_contract_parking_lot_code"),
        "fleet_parking_contract",
        ["parking_lot_code"],
        unique=False,
    )


def downgrade() -> None:
    """Drop the contract table; the ledger beside it is untouched."""
    op.drop_index(
        op.f("ix_fleet_parking_contract_parking_lot_code"), table_name="fleet_parking_contract"
    )
    op.drop_table("fleet_parking_contract")

"""add fleet parking contract table

Revision ID: 21
Revises: 20
Create Date: 2026-10-23 05:19:10.030881

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "21"
down_revision: str | Sequence[str] | None = "20"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "fleet_parking_contract",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("parking_lot_code", sa.String(length=14), nullable=False),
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
    """Downgrade schema."""
    op.drop_index(
        op.f("ix_fleet_parking_contract_parking_lot_code"), table_name="fleet_parking_contract"
    )
    op.drop_table("fleet_parking_contract")

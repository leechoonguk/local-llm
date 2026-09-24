"""add fleet ledger parking lot table

The 공영주차장 ledger of the 도시 모빌리티 포털 (service M120): one row per
주차장코드, replaced whole by `sync_fleet_ledger_parking_lot` every night. The
first table of the `fleet` domain.

Widths come from a walk of the whole feed (4,820 rows, 2026-09-24), not from a
first page — the numbers are beside the columns in the model. 요금 안내 is
`Text` because its length is the portal's editorial choice.

Revision ID: 337
Revises: 336
Create Date: 2026-09-24 18:50:50.708483

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "337"
down_revision: str | Sequence[str] | None = "336"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """The ledger: one row per 주차장코드, the code unique and indexed."""
    op.create_table(
        "fleet_ledger_parking_lot",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("parking_lot_code", sa.String(length=32), nullable=False),
        sa.Column("parking_lot_name", sa.String(length=120), nullable=True),
        sa.Column("address", sa.String(length=200), nullable=True),
        sa.Column("parking_kind", sa.String(length=32), nullable=True),
        sa.Column("total_slots", sa.Integer(), nullable=True),
        sa.Column("charge_info", sa.Text(), nullable=True),
        sa.Column("operator_name", sa.String(length=120), nullable=True),
        sa.Column("last_updated_date", sa.String(length=20), nullable=True),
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
    op.create_index(
        op.f("ix_fleet_ledger_parking_lot_parking_lot_code"),
        "fleet_ledger_parking_lot",
        ["parking_lot_code"],
        unique=False,
    )


def downgrade() -> None:
    """Drop the ledger; its job and its schedule row go with the revisions that seeded them."""
    op.drop_index(
        op.f("ix_fleet_ledger_parking_lot_parking_lot_code"), table_name="fleet_ledger_parking_lot"
    )
    op.drop_table("fleet_ledger_parking_lot")

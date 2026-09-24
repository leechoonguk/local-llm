"""add vehicle table

The operations cars the team books for site visits. `plate` is unique (the
service answers 409 before the index would), `grounded` defaults to false.

Revision ID: 333
Revises: 332
Create Date: 2026-09-24 19:18:54.388278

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
    """The vehicle table, its plate unique and indexed for the search box."""
    op.create_table(
        "vehicle",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("plate", sa.String(length=40), nullable=False),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column("grounded", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("inspected_at", sa.DateTime(timezone=True), nullable=True),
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
    )
    op.create_index(op.f("ix_vehicle_plate"), "vehicle", ["plate"], unique=True)


def downgrade() -> None:
    """Drop the vehicle table and its plate index."""
    op.drop_index(op.f("ix_vehicle_plate"), table_name="vehicle")
    op.drop_table("vehicle")

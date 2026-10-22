"""add component table

The json-render catalog the agent composes its screens from: a primitive the
frontend registry draws, or a composite spec built over primitives.

Revision ID: 351
Revises: 350
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "351"
down_revision: str | Sequence[str] | None = "350"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """The catalog: one row per component code."""
    op.create_table(
        "component",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(length=64), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("description", sa.String(length=1024), nullable=False),
        sa.Column("props_schema", sa.JSON(), nullable=False),
        sa.Column("slots", sa.JSON(), server_default="[]", nullable=False),
        sa.Column("spec", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("accepts", sa.String(length=128), nullable=True),
        sa.Column("enabled", sa.Boolean(), server_default=sa.text("true"), nullable=False),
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
        sa.CheckConstraint(
            "(kind = 'COMPOSITE') = (spec IS NOT NULL)", name="ck_component_composite_spec"
        ),
        sa.CheckConstraint("kind IN ('PRIMITIVE', 'COMPOSITE')", name="ck_component_kind"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code", name="uq_component_code"),
    )


def downgrade() -> None:
    """Drop the component table."""
    op.drop_table("component")

"""add llm table

The chat models an operator registers: one row per model, at most one active.
The chat reads the active row per turn, so switching a model is a row edit.

Revision ID: 350
Revises: 349
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "350"
down_revision: str | Sequence[str] | None = "349"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """The model registry, with its provider, wire and limits as check constraints."""
    op.create_table(
        "llm",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(length=64), nullable=False),
        sa.Column("description", sa.String(length=512), nullable=True),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("base_url", sa.String(length=512), nullable=False),
        sa.Column("model", sa.String(length=128), nullable=False),
        sa.Column("api_token", sa.String(length=2048), nullable=True),
        sa.Column("timeout_ms", sa.Integer(), nullable=False),
        sa.Column("thinking_mode", sa.String(length=8), nullable=False),
        sa.Column(
            "reasoning_effort", sa.String(length=8), server_default="DEFAULT", nullable=False
        ),
        sa.Column("max_output_tokens", sa.Integer(), nullable=True),
        sa.Column("active", sa.Boolean(), server_default=sa.text("false"), nullable=False),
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
            "provider IN ('OPENAI_COMPATIBLE', 'GEMINI', 'ANTHROPIC')", name="ck_llm_provider"
        ),
        sa.CheckConstraint(
            "reasoning_effort IN ('DEFAULT', 'LOW', 'MEDIUM', 'HIGH')",
            name="ck_llm_reasoning_effort",
        ),
        sa.CheckConstraint(
            "thinking_mode IN ('DEFAULT', 'ON', 'OFF')", name="ck_llm_thinking_mode"
        ),
        sa.CheckConstraint(
            "max_output_tokens IS NULL OR max_output_tokens > 0", name="ck_llm_max_output_tokens"
        ),
        sa.CheckConstraint("timeout_ms > 0", name="ck_llm_timeout"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("code", name="uq_llm_code"),
    )


def downgrade() -> None:
    """Drop the llm table."""
    op.drop_table("llm")

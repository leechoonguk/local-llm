"""add library title derived table

Revision ID: 347
Revises: 346

One row per catalogued edition with its holding counts and its newest loan
month, rebuilt nightly by `derive_library_tables` off the three library
ledgers.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "347"
down_revision: str | Sequence[str] | None = "346"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """The derived table: one row per ISBN, the key unique, author and subject indexed."""
    op.create_table(
        "library_title",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("isbn", sa.String(length=32), nullable=False),
        sa.Column("title", sa.Text(), nullable=True),
        sa.Column("author", sa.Text(), nullable=True),
        sa.Column("publisher", sa.Text(), nullable=True),
        sa.Column("published_year", sa.String(length=16), nullable=True),
        sa.Column("subject_code", sa.String(length=16), nullable=True),
        sa.Column("language_code", sa.String(length=16), nullable=True),
        sa.Column("branch_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("copy_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("available_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("latest_period", sa.String(length=8), nullable=True),
        sa.Column("latest_loan_count", sa.Integer(), nullable=True),
        sa.Column("latest_reservation_count", sa.Integer(), nullable=True),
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
    op.create_index(op.f("ix_library_title_author"), "library_title", ["author"], unique=False)
    op.create_index(op.f("ix_library_title_isbn"), "library_title", ["isbn"], unique=True)
    op.create_index(
        "ix_library_title_subject_code", "library_title", ["subject_code"], unique=False
    )


def downgrade() -> None:
    """Drop the library title table."""
    op.drop_index("ix_library_title_subject_code", table_name="library_title")
    op.drop_index(op.f("ix_library_title_isbn"), table_name="library_title")
    op.drop_index(op.f("ix_library_title_author"), table_name="library_title")
    op.drop_table("library_title")

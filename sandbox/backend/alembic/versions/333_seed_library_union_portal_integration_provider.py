"""seed library union portal integration provider

Revision ID: 333
Revises: 332

The library union portal - a fictional open-data portal this sandbox reads as
its domain-neutral provider. It does not exist: the host is under `.example`
(RFC 2606), so no call ever leaves a test, and every exchange the contract
fixtures record is invented in the portal's documented shape.

One portal, one host, one credential, an operation per dataset under it: the
title catalogue, the branch holdings and the monthly loan statistics, all
three keyed by ISBN.
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "333"
down_revision: str | Sequence[str] | None = "332"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PROVIDER_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/library-union-portal/provider")

BASE_URL = "https://api.library-union.example"


def _provider_table():
    return table(
        "integration_provider",
        column("id", sa.Uuid()),
        column("code", sa.String()),
        column("display_name", sa.String()),
        column("base_url", sa.String()),
        column("enabled", sa.Boolean()),
        column("created_by", sa.String()),
        column("updated_by", sa.String()),
    )


def upgrade() -> None:
    """The portal row: an API (the default transport), no rate floor of its own."""
    op.bulk_insert(
        _provider_table(),
        [
            {
                "id": PROVIDER_ID,
                "code": "library-union-portal",
                "display_name": "도서관 연합 포털 OpenAPI",
                "base_url": BASE_URL,
                "enabled": True,
                "created_by": "migration",
                "updated_by": "migration",
            }
        ],
    )


def downgrade() -> None:
    """Delete the portal row; its secret and operations cascade with it."""
    provider = _provider_table()
    op.get_bind().execute(provider.delete().where(provider.c.id == PROVIDER_ID))

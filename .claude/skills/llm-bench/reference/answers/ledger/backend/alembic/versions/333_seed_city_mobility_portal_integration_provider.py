"""seed city mobility integration provider

도시 모빌리티 포털 — a second portal, not a second service of the food provider:
a different host, a different key, and the key travels in the path as this
portal's own segment. Sharing a provider row would share the credential, which
would then be wrong for both.

Revision ID: 333
Revises: 332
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

PROVIDER_ID = uuid5(NAMESPACE_URL, "fast-api-standard/city-mobility-portal/provider")
BASE_URL = "https://portal.example.org"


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
    op.bulk_insert(
        _provider_table(),
        [
            {
                "id": PROVIDER_ID,
                "code": "city-mobility-portal",
                "display_name": "도시 모빌리티 포털",
                "base_url": BASE_URL,
                "enabled": True,
                "created_by": "migration",
                "updated_by": "migration",
            }
        ],
    )


def downgrade() -> None:
    provider = _provider_table()
    op.get_bind().execute(provider.delete().where(provider.c.id == PROVIDER_ID))

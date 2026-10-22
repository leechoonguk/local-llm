"""seed city mobility portal integration provider

Revision ID: 15
Revises: 14

The 도시 모빌리티 포털 - a second portal, not a second service of the library
union portal: another host, another credential, and the key travels as a path
segment of this portal's own URL shape. Sharing the library provider row would
share its key, which would then be wrong for both.

Fictional like its sibling: the host is under `.example` (RFC 2606), so no call
ever leaves a test, and the contract fixture records an exchange written in the
portal's measured shape.
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "15"
down_revision: str | Sequence[str] | None = "14"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PROVIDER_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/city-mobility-portal/provider")

BASE_URL = "https://api.city-mobility.example"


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
    """Delete the portal row; its secret and operations cascade with it."""
    provider = _provider_table()
    op.get_bind().execute(provider.delete().where(provider.c.id == PROVIDER_ID))

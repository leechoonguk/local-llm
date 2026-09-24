"""seed city mobility integration secret

The portal issues its own key, and it travels as a **path segment**
(/mobility/{key}/M120/json/1/500) rather than a query parameter — which is why
the field that carries it is a PATH row with value_source SECRET.

The value here is a placeholder: an issued key is operational input, replaced
in the environment that holds one (`POST /integration/{id}/secrets`).

Revision ID: 334
Revises: 333
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, UUID, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "334"
down_revision: str | Sequence[str] | None = "333"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PROVIDER_ID = uuid5(NAMESPACE_URL, "fast-api-standard/city-mobility-portal/provider")
ACCESS_KEY = "issued-key"


def _id(kind: str) -> UUID:
    return uuid5(NAMESPACE_URL, f"fast-api-standard/city-mobility-portal/{kind}")


def _secret_table():
    return table(
        "integration_secret",
        column("id", sa.Uuid()),
        column("provider_id", sa.Uuid()),
        column("name", sa.String()),
        column("value", sa.String()),
        column("description", sa.String()),
        column("enabled", sa.Boolean()),
        column("created_by", sa.String()),
        column("updated_by", sa.String()),
    )


def upgrade() -> None:
    op.bulk_insert(
        _secret_table(),
        [
            {
                "id": _id("secret:access-key"),
                "provider_id": PROVIDER_ID,
                "name": "access-key",
                "value": ACCESS_KEY,
                "description": "도시 모빌리티 포털에서 발급된 인증키 (경로 세그먼트로 전달)",
                "enabled": True,
                "created_by": "migration",
                "updated_by": "migration",
            }
        ],
    )


def downgrade() -> None:
    secret = _secret_table()
    op.get_bind().execute(secret.delete().where(secret.c.id == _id("secret:access-key")))

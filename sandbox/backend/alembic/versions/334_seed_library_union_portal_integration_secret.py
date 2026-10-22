"""seed library union portal integration secret

Revision ID: 334
Revises: 333

The portal issues one key per account and every operation sends it as the
`apiKey` query parameter, so it is one named secret on the provider and every
field that carries it points here. The value is a placeholder: the portal is
fictional, and an operator who points the provider at a real host replaces it
through `PUT /integration/{id}`.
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

PROVIDER_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/library-union-portal/provider")

# Invented, like the portal: nothing answers to it.
SERVICE_KEY = "lup-sandbox-0000-0000-0000"


def _id(kind: str) -> UUID:
    return uuid5(NAMESPACE_URL, f"local-llm-sandbox/library-union-portal/{kind}")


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
    """The one key every operation of the portal sends."""
    op.bulk_insert(
        _secret_table(),
        [
            {
                "id": _id("secret:service-key"),
                "provider_id": PROVIDER_ID,
                "name": "service-key",
                "value": SERVICE_KEY,
                "description": "도서관 연합 포털에서 발급된 인증키 (apiKey 쿼리 파라미터로 전달)",
                "enabled": True,
                "created_by": "migration",
                "updated_by": "migration",
            }
        ],
    )


def downgrade() -> None:
    """Delete the portal's key."""
    secret = _secret_table()
    op.get_bind().execute(secret.delete().where(secret.c.provider_id == PROVIDER_ID))

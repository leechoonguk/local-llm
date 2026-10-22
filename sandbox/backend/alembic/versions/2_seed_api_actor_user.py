"""seed api actor user

The account every `api/*.http` file authenticates as. Seeding it here - rather
than having each file create one - is what makes the files runnable from an
editor: `make db-init` leaves the account in place, so the first block is a
login, not a signup.

No condition guards this insert. A migration is a deterministic step: the same
chain must produce the same rows everywhere, or "it works on my machine" becomes
a schema question. This repository therefore ships a test account with known
credentials; a deployment that must not have it removes or rotates the row as
part of its own procedure, outside the migration chain.

Revision ID: 2
Revises: 1
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "2"
down_revision: str | Sequence[str] | None = "1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ACTOR_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/api-actor")
ACTOR_USERNAME = "api-actor"
ACTOR_EMAIL = "api-actor@example.com"
# argon2id hash of "api-actor-secret" - the credentials api/*.http declares.
ACTOR_PASSWORD_HASH = (
    "$argon2id$v=19$m=65536,t=3,p=4$kkOm8fWbs9aTitCTrYqgRQ$"
    "DSwkfGQjpBHHkfE+NPcTa5Fz5ZoIvMEnu8W5AWmma90"
)


def _user_table():
    return table(
        "user",
        column("id", sa.Uuid()),
        column("username", sa.String()),
        column("email", sa.String()),
        column("hashed_password", sa.String()),
        column("created_by", sa.String()),
        column("updated_by", sa.String()),
    )


def upgrade() -> None:
    """The api actor's row."""
    op.bulk_insert(
        _user_table(),
        [
            {
                "id": ACTOR_ID,
                "username": ACTOR_USERNAME,
                "email": ACTOR_EMAIL,
                "hashed_password": ACTOR_PASSWORD_HASH,
                "created_by": "migration",
                "updated_by": "migration",
            }
        ],
    )


def downgrade() -> None:
    """Delete the api actor's row."""
    user = _user_table()
    op.get_bind().execute(user.delete().where(user.c.id == ACTOR_ID))

"""seed library holding integration operation

Revision ID: 337
Revises: 336

지점별 소장 현황 - `/openapi/v1/holdings` on the library union portal (fictional, revision 333),
the same host, key and page window as every sibling operation of the portal.

Branch holdings - one row per (ISBN, branch): how many copies the branch holds
of the edition and how many are on the shelf right now. A title no branch holds
has no row here at all.

The portal's documented shape: the PAGE family (`pageNo`/`numOfRows`), a
`header`/`body` envelope with `resultCode` `00` on success, and the records as
a plain array under `/body/items`. A page past the last record is `00` with an
empty `items`, which the walk reads as the end of the feed. The documented cap
is 500 rows a page, and the operation states it (`page_size`).
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "337"
down_revision: str | Sequence[str] | None = "336"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PROVIDER_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/library-union-portal/provider")
OPERATION_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/library-union-portal/search-library-holding")

PAGE_ROOT = "/body/items"
PATH_TEMPLATE = "/openapi/v1/holdings"


def _operation_table():
    return table(
        "integration_operation",
        column("id", sa.Uuid()),
        column("provider_id", sa.Uuid()),
        column("code", sa.String()),
        column("method", sa.String()),
        column("path_template", sa.String()),
        column("request_media_type", sa.String()),
        column("response_format", sa.String()),
        column("response_root", sa.String()),
        column("page_size", sa.Integer()),
        column("connect_timeout_ms", sa.Integer()),
        column("read_timeout_ms", sa.Integer()),
        column("max_retries", sa.Integer()),
        column("retry_base_ms", sa.Integer()),
        column("retry_max_ms", sa.Integer()),
        column("idempotent", sa.Boolean()),
        column("request_schema", sa.JSON(none_as_null=True)),
        column("quota_codes", sa.JSON()),
        column("enabled", sa.Boolean()),
        column("created_by", sa.String()),
        column("updated_by", sa.String()),
    )


def upgrade() -> None:
    """The operation row: a JSON page under `/body/items`, 500 rows a window."""
    op.bulk_insert(
        _operation_table(),
        [
            {
                "id": OPERATION_ID,
                "provider_id": PROVIDER_ID,
                "code": "search-library-holding",
                "method": "GET",
                "path_template": PATH_TEMPLATE,
                "request_media_type": None,
                "response_format": "JSON",
                "response_root": PAGE_ROOT,
                # The portal's documented cap on one page.
                "page_size": 500,
                "connect_timeout_ms": 5000,
                "read_timeout_ms": 10000,
                "max_retries": 2,
                "retry_base_ms": 200,
                "retry_max_ms": 1000,
                "idempotent": True,
                "request_schema": None,
                "quota_codes": {},
                "enabled": True,
                "created_by": "migration",
                "updated_by": "migration",
            }
        ],
    )


def downgrade() -> None:
    """Delete the operation row; its fields cascade with it."""
    operation = _operation_table()
    op.get_bind().execute(operation.delete().where(operation.c.id == OPERATION_ID))

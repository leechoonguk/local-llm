"""seed parking lot integration operation

공영주차장 (service M120) on the 도시 모빌리티 포털 seeded at revision 333 — the
first operation of that portal, so the provider and its path-carried key are
referenced rather than duplicated.

Measured: the URL is `.../{page_no}/{num_of_rows}` with an optional filter
appended as a trailing path segment (변수명=값). The response wrapper is
`{"M120": {...}}` with `total_count` at the wrapper level and the row array
under `M120/row`.

Unfiltered total_count is 4820. One call answers at most 500 rows; asking for
more returns ERROR-330.

Revision ID: 335
Revises: 334
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "335"
down_revision: str | Sequence[str] | None = "334"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PROVIDER_ID = uuid5(NAMESPACE_URL, "fast-api-standard/city-mobility-portal/provider")
OPERATION_ID = uuid5(NAMESPACE_URL, "fast-api-standard/city-mobility-portal/search-parking-lot")

PAGE_ROOT = "/M120/row"
PATH_TEMPLATE = "/mobility/{access_key}/{service_id}/{data_type}/{page_no}/{num_of_rows}"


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
        column("connect_timeout_ms", sa.Integer()),
        column("read_timeout_ms", sa.Integer()),
        column("max_retries", sa.Integer()),
        column("retry_base_ms", sa.Integer()),
        column("retry_max_ms", sa.Integer()),
        column("page_size", sa.Integer()),
        column("idempotent", sa.Boolean()),
        column("request_schema", sa.JSON(none_as_null=True)),
        column("enabled", sa.Boolean()),
        column("created_by", sa.String()),
        column("updated_by", sa.String()),
    )


def upgrade() -> None:
    op.bulk_insert(
        _operation_table(),
        [
            {
                "id": OPERATION_ID,
                "provider_id": PROVIDER_ID,
                "code": "search-parking-lot",
                "method": "GET",
                "path_template": PATH_TEMPLATE,
                "request_media_type": None,
                "response_format": "JSON",
                "response_root": PAGE_ROOT,
                "connect_timeout_ms": 5000,
                "read_timeout_ms": 15000,
                "max_retries": 2,
                "retry_base_ms": 200,
                "retry_max_ms": 1000,
                # The portal's own ceiling (ERROR-330 above it), not the food portal's 1,000.
                "page_size": 500,
                "idempotent": True,
                "request_schema": None,
                "enabled": True,
                "created_by": "migration",
                "updated_by": "migration",
            }
        ],
    )


def downgrade() -> None:
    operation = _operation_table()
    op.get_bind().execute(operation.delete().where(operation.c.id == OPERATION_ID))

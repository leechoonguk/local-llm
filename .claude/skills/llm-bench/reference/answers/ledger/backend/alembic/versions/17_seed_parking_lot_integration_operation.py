"""seed parking lot integration operation

Revision ID: 17
Revises: 16

공영주차장 (service `M120`) on the 도시 모빌리티 포털 (revision 15) - the first
operation of that portal, so it references the provider and its path-carried
key rather than duplicating them.

Measured (ledger_spec, the measurement the integration skill's steps 1-2 made):

- the URL is `/mobility/{access_key}/M120/json/{page_no}/{num_of_rows}`, and an
  optional filter is one more trailing path segment `변수명=값` - not a query
  string;
- the wrapper is `{"M120": {"total_count": "<string>", "RESULT": {...}, "row": [...]}}`,
  the records a plain array under `/M120/row`;
- the verdict is `/M120/RESULT/CODE`: `INFO-000` (rows) and `INFO-200` (no rows)
  are the only codes measured, neither an error. A page past the last one is
  `INFO-200`, so the job ends on that code as well as on a short page;
- one call answers at most 1000 rows (`ERROR-336` above it) - this portal's
  ceiling, not the library portal's 500. The operation states it (`page_size`);
- the whole feed is 4,820 rows: five windows of 1000 a night.
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "17"
down_revision: str | Sequence[str] | None = "16"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PROVIDER_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/city-mobility-portal/provider")
OPERATION_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/city-mobility-portal/search-parking-lot")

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
    """The operation row: a JSON page under `/M120/row`, 1000 rows a window."""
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
                # The portal's measured cap on one call (ERROR-336 above it).
                "page_size": 1000,
                "connect_timeout_ms": 5000,
                "read_timeout_ms": 15000,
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

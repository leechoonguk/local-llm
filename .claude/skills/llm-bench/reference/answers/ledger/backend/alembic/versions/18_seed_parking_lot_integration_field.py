"""seed parking lot integration field

Revision ID: 18
Revises: 17

The wire contract of `search-parking-lot` as measured (ledger_spec): the key,
the service and the data type as path segments, the page window as the last two
segments, the two optional filters as one trailing `변수명=값` segment on the
way out; the envelope verdict and one RESPONSE row per published column on the
way back.

The page against the measured record, column by column: 8 documented,
8 measured (the whole feed, 4,820 rows), none missing, none extra.

| wire | 항목 | key |
|---|---|---|
| `PKLT_CD` | 주차장코드 | `parking_lot_code` |
| `PKLT_NM` | 주차장명 | `parking_lot_name` |
| `ADDR` | 소재지 주소 | `address` |
| `PKLT_KND` | 주차장 종류 | `parking_kind` |
| `TOT_PKLT_CNT` | 총 주차면수 | `total_slot_count` |
| `CHRGE_INFO` | 요금 안내 | `charge_info` |
| `OPER_INSTT_NM` | 운영기관명 | `operator_name` |
| `LAST_UPDT_DT` | 최종 갱신일 | `last_updated_date` |
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, UUID, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "18"
down_revision: str | Sequence[str] | None = "17"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OPERATION_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/city-mobility-portal/search-parking-lot")
SECRET_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/city-mobility-portal/secret:access-key")

# REQUEST — (key, wire_path, location, value_source, value, value_type, required, description, sensitive, ordinal)
#
# Everything but the filters is a `{placeholder}` of the path template. The
# filters are PATH_QUERY: the portal reads them only as a trailing path segment
# (`변수명=값`) after the window, and a real query string is not its transport.
# The window is the PAGE family: CALLER, required, no default.
REQUEST_ROWS = [
    ('access_key', 'access_key', 'PATH', 'SECRET', None, 'STRING', True,
     '인증키 — 도시 모빌리티 포털에서 발급된 인증키 (경로 세그먼트)', True, 0),
    ('service_id', 'service_id', 'PATH', 'LITERAL', 'M120', 'STRING', True,
     '서비스명 — M120 공영주차장', False, 1),
    ('data_type', 'data_type', 'PATH', 'LITERAL', 'json', 'STRING', True,
     '요청 파일 타입 — json', False, 2),
    ('page_no', 'page_no', 'PATH', 'CALLER', None, 'INTEGER', True,
     '페이지 번호 — 1부터', False, 3),
    ('num_of_rows', 'num_of_rows', 'PATH', 'CALLER', None, 'INTEGER', True,
     '한 페이지 행 수 — 1000이 상한, 넘으면 ERROR-336', False, 4),
    ('parking_kind', 'PKLT_KND', 'PATH_QUERY', 'CALLER', None, 'STRING', False,
     '주차장 종류 — 공영 / 민영 / 부설', False, 5),
    ('operator_name', 'OPER_INSTT_NM', 'PATH_QUERY', 'CALLER', None, 'STRING', False,
     '운영기관명', False, 6),
]

# ENVELOPE — (key, wire_path, match_mode, expected_values, description, ordinal)
#
# Every outcome is HTTP 200; the verdict is the wrapper's. INFO-000 (rows) and
# INFO-200 (no rows - also the page past the last one) are the only measured
# codes, and both are success. Anything else refuses the call. The spec names
# no message node, so none is seeded - a pointer nobody measured is a guess.
ENVELOPE_ROWS = [
    ('result_code', '/M120/RESULT/CODE', 'ONE_OF', ["INFO-000", "INFO-200"],
     '결과코드 — INFO-000 정상 / INFO-200 해당 데이터 없음 — 그 밖의 코드는 호출을 거부한다', 0),
    ('total_count', '/M120/total_count', None, None,
     '전체 결과 수 — 문자열로 온다, 창을 어디까지 옮길 수 있는지 알려준다', 1),
]

# RESPONSE — (key, wire_path, value_type, description, required, ordinal)
#
# Every pointer is relative to one element of `/M120/row`. Every row is STRING:
# 총 주차면수 arrives as text and as an empty string when the lot does not
# publish one, which an INTEGER row would turn into a 502 - the ledger's wire
# dialect reads it as a count instead.
RESPONSE_ROWS = [
    ('parking_lot_code', '/PKLT_CD', 'STRING', '주차장코드 — 이 피드의 자연키, 전량에서 고유', True, 0),
    ('parking_lot_name', '/PKLT_NM', 'STRING', '주차장명', False, 1),
    ('address', '/ADDR', 'STRING', '소재지 주소', False, 2),
    ('parking_kind', '/PKLT_KND', 'STRING', '주차장 종류 — 공영 / 민영 / 부설', False, 3),
    ('total_slot_count', '/TOT_PKLT_CNT', 'STRING',
     '총 주차면수(면) — 빈 문자열은 미기재다(0이 아니다)', False, 4),
    ('charge_info', '/CHRGE_INFO', 'STRING', '요금 안내 — 포털이 여러 항목을 한 문자열로 잇는다', False, 5),
    ('operator_name', '/OPER_INSTT_NM', 'STRING', '운영기관명', False, 6),
    ('last_updated_date', '/LAST_UPDT_DT', 'STRING', '최종 갱신일(YYYYMMDD)', False, 7),
]


def _id(kind: str) -> UUID:
    return uuid5(NAMESPACE_URL, "local-llm-sandbox/city-mobility-portal/search-parking-lot/" + kind)


def _field_table():
    return table(
        "integration_field",
        column("id", sa.Uuid()),
        column("operation_id", sa.Uuid()),
        column("direction", sa.String()),
        column("location", sa.String()),
        column("key", sa.String()),
        column("wire_path", sa.String()),
        column("value_source", sa.String()),
        column("value", sa.JSON(none_as_null=True)),
        column("secret_id", sa.Uuid()),
        column("value_type", sa.String()),
        column("format", sa.String()),
        column("required", sa.Boolean()),
        column("description", sa.String()),
        column("sensitive", sa.Boolean()),
        column("ordinal", sa.Integer()),
        column("enabled", sa.Boolean()),
        column("match_mode", sa.String()),
        column("expected_values", sa.JSON(none_as_null=True)),
        column("created_by", sa.String()),
        column("updated_by", sa.String()),
    )


def _rows() -> list[dict[str, object]]:
    rows: list[dict[str, object]] = [
        {
            "id": _id(f"field:REQUEST:{key}"),
            "operation_id": OPERATION_ID,
            "direction": "REQUEST",
            "location": location,
            "key": key,
            "wire_path": wire_path,
            "value_source": value_source,
            "value": value,
            "secret_id": SECRET_ID if value_source == "SECRET" else None,
            "value_type": value_type,
            "format": None,
            "required": required,
            "description": description,
            "sensitive": sensitive,
            "ordinal": ordinal,
            "enabled": True,
            "match_mode": None,
            "expected_values": None,
            "created_by": "migration",
            "updated_by": "migration",
        }
        for key, wire_path, location, value_source, value, value_type, required, description, sensitive, ordinal in REQUEST_ROWS
    ]
    rows.extend(
        {
            "id": _id(f"field:ENVELOPE:{key}"),
            "operation_id": OPERATION_ID,
            "direction": "RESPONSE",
            "location": "ENVELOPE",
            "key": key,
            "wire_path": wire_path,
            "value_source": None,
            "value": None,
            "secret_id": None,
            "value_type": "STRING",
            "format": None,
            "required": match_mode is not None,
            "description": description,
            "sensitive": False,
            "ordinal": ordinal,
            "enabled": True,
            "match_mode": match_mode,
            "expected_values": expected_values,
            "created_by": "migration",
            "updated_by": "migration",
        }
        for key, wire_path, match_mode, expected_values, description, ordinal in ENVELOPE_ROWS
    )
    rows.extend(
        {
            "id": _id(f"field:RESPONSE:{key}"),
            "operation_id": OPERATION_ID,
            "direction": "RESPONSE",
            "location": "BODY",
            "key": key,
            "wire_path": wire_path,
            "value_source": None,
            "value": None,
            "secret_id": None,
            "value_type": value_type,
            "format": None,
            "required": required,
            "description": description,
            "sensitive": False,
            "ordinal": ordinal,
            "enabled": True,
            "match_mode": None,
            "expected_values": None,
            "created_by": "migration",
            "updated_by": "migration",
        }
        for key, wire_path, value_type, description, required, ordinal in RESPONSE_ROWS
    )
    return rows


def upgrade() -> None:
    """Every wire field of the operation, in one table."""
    op.bulk_insert(_field_table(), _rows())


def downgrade() -> None:
    """Delete the operation's fields."""
    field = _field_table()
    op.get_bind().execute(field.delete().where(field.c.operation_id == OPERATION_ID))

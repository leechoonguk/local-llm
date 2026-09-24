"""seed parking lot integration field

The caller inputs, the envelope this portal states its outcome in, and every
column the 공영주차장 feed answers.

Revision ID: 336
Revises: 335
"""

from collections.abc import Sequence
from uuid import NAMESPACE_URL, UUID, uuid5

import sqlalchemy as sa
from sqlalchemy.sql import column, table

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "336"
down_revision: str | Sequence[str] | None = "335"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OPERATION_ID = uuid5(NAMESPACE_URL, "fast-api-standard/city-mobility-portal/search-parking-lot")
SECRET_ID = uuid5(NAMESPACE_URL, "fast-api-standard/city-mobility-portal/secret:access-key")

# REQUEST — (key, wire_path, location, value_source, value, value_type, required, description, sensitive, ordinal)
#
# The key is the one seeded at revision 334: one credential per portal, referenced by
# FK, so rotating it stays a single row.
#
# Filters are PATH_QUERY: they travel as a trailing path segment (변수명=값) after
# the window. Measured: sending them as a real query string is accepted and silently
# ignored.
#
# page_no/num_of_rows are the PAGE paging family: CALLER, required, no default. This
# portal answers at most 500 rows to one call (ERROR-330 above it), which is narrower
# than the food portal's 1000.
REQUEST_ROWS = [
    ('access_key', 'access_key', 'PATH', 'SECRET', None, 'STRING', True,
     '인증키 — 포털에서 발급된 인증키 (경로 세그먼트)', True, 0),
    ('service_id', 'service_id', 'PATH', 'LITERAL', 'M120', 'STRING', True,
     '서비스명 — 공영주차장 정보', False, 1),
    ('data_type', 'data_type', 'PATH', 'LITERAL', 'json', 'STRING', True,
     '요청파일 타입 — xml : xml파일 , json : json파일', False, 2),
    ('page_no', 'page_no', 'PATH', 'CALLER', None, 'INTEGER', True,
     '페이지 번호 — 1부터', False, 3),
    ('num_of_rows', 'num_of_rows', 'PATH', 'CALLER', None, 'INTEGER', True,
     '한 페이지 행 수 — 최대 500 (초과 시 ERROR-330)', False, 4),
    ('parking_kind', 'PKLT_KND', 'PATH_QUERY', 'CALLER', None, 'STRING', False,
     '주차장 종류 — 공영 / 민영 / 부설', False, 5),
    ('operator_name', 'OPER_INSTT_NM', 'PATH_QUERY', 'CALLER', None, 'STRING', False,
     '운영기관명 — 운영기관을 입력한다', False, 6),
]

# ENVELOPE — (key, wire_path, match_mode, expected_values, description, ordinal)
#
# The provider answers HTTP 200 for every outcome and states the real one here.
# Measured: INFO-000 정상 처리 / INFO-200 해당하는 데이터가 없습니다 — 그 밖의 코드는 호출을 거부한다
ENVELOPE_ROWS = [
    ('result_code', '/M120/RESULT/CODE', 'ONE_OF', ["INFO-000", "INFO-200"],
     'INFO-000 정상 처리 / INFO-200 해당하는 데이터가 없습니다 — 그 밖의 코드는 호출을 거부한다', 0),
    ('result_message', '/M120/RESULT/MSG', None, None,
     '메세지설명 — provider가 보내는 사람이 읽는 사유', 1),
    ('total_count', '/M120/total_count', None, None,
     '조건에 해당하는 전체 건수 — 창과 무관하게 필터가 맞춘 건수다', 2),
]

# RESPONSE — (key, wire_path, description, required, ordinal)
#
# Measured over the whole feed (4,820 rows): the widths are in the ledger model
# beside each column.
RESPONSE_ROWS = [
    ('parking_lot_code', '/PKLT_CD', '주차장코드 — 이 피드의 자연키, 전량에서 고유', True, 0),
    ('parking_lot_name', '/PKLT_NM', '주차장명', False, 1),
    ('address', '/ADDR', '소재지 주소', False, 2),
    ('parking_kind', '/PKLT_KND', '주차장 종류 — 공영 / 민영 / 부설', False, 3),
    ('total_slots', '/TOT_PKLT_CNT', '총 주차면수 — 빈 문자열은 미기재다(0이 아니다)', False, 4),
    ('charge_info', '/CHRGE_INFO', '요금 안내 — 포털이 여러 항목을 한 문자열로 잇는다', False, 5),
    ('operator_name', '/OPER_INSTT_NM', '운영기관명', False, 6),
    ('last_updated_date', '/LAST_UPDT_DT', '최종 갱신일 (YYYYMMDD)', False, 7),
]


def _id(kind: str) -> UUID:
    return uuid5(NAMESPACE_URL, f"fast-api-standard/city-mobility-portal/search-parking-lot/{kind}")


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
            "value_type": "STRING",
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
        for key, wire_path, description, required, ordinal in RESPONSE_ROWS
    )
    return rows


def upgrade() -> None:
    op.bulk_insert(_field_table(), _rows())


def downgrade() -> None:
    field = _field_table()
    op.get_bind().execute(field.delete().where(field.c.operation_id == OPERATION_ID))

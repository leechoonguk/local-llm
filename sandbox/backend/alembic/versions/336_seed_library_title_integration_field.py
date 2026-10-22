"""seed library title integration field

Revision ID: 336
Revises: 335

The wire contract of `search-library-title` as the portal documents it: the key, the
page window and the response format on the way out, the envelope verdict and
one RESPONSE row per published column on the way back. No caller filter is
seeded - a ledger is the whole feed, walked by position (rule://backend-ledger).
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

OPERATION_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/library-union-portal/search-library-title")
SECRET_ID = uuid5(NAMESPACE_URL, "local-llm-sandbox/library-union-portal/secret:service-key")

# REQUEST — (key, wire_path, location, value_source, value, value_type, required, description, sensitive, ordinal)
REQUEST_ROWS = [
    ('service_key', 'apiKey', 'QUERY', 'SECRET', None, 'STRING', True,
     '인증키 — 도서관 연합 포털에서 발급된 인증키', True, 0),
    ('page_no', 'pageNo', 'QUERY', 'CALLER', None, 'INTEGER', True,
     '페이지 번호 — 1부터', False, 1),
    ('num_of_rows', 'numOfRows', 'QUERY', 'CALLER', None, 'INTEGER', True,
     '한 페이지 결과수 — 500이 상한, 넘으면 resultCode 10', False, 2),
    ('type', 'type', 'QUERY', 'LITERAL', 'json', 'STRING', False,
     '응답데이터 형식 — 생략하면 xml 로 답한다', False, 3),
]

# ENVELOPE — (key, wire_path, match_mode, expected_values, description, ordinal)
#
# Every outcome is HTTP 200; the verdict is the envelope's. A page past the
# last record is `00` with an empty `items`, the walk's own end rule.
ENVELOPE_ROWS = [
    ('result_code', '/header/resultCode', 'ONE_OF', ["00"],
     '결과코드 — 00 정상 / 10 요청 파라미터 오류 / 30 등록되지 않은 인증키 — 그 밖의 코드는 호출을 거부한다', 0),
    ('result_message', '/header/resultMsg', None, None,
     '결과메시지 — NORMAL SERVICE., 또는 거부 사유', 1),
    ('total_count', '/body/totalCount', None, None,
     '전체 결과 수 — 창을 어디까지 옮길 수 있는지 알려준다', 2),
]

# RESPONSE — (key, wire_path, value_type, description, required, ordinal)
#
# Every pointer is relative to one element of `/body/items`; an element is the
# record itself.
RESPONSE_ROWS = [
    ('isbn', '/ISBN', 'STRING', 'ISBN-13 — 이 피드의 자연키', True, 0),
    ('title', '/TITLE_NM', 'STRING', '서명', False, 1),
    ('author', '/AUTHR_NM', 'STRING', '저자 — 공저는 원문 그대로 이어 붙인다', False, 2),
    ('publisher', '/PBLSHR_NM', 'STRING', '발행처', False, 3),
    ('published_year', '/PBLICTE_YEAR', 'STRING', '발행연도(YYYY)', False, 4),
    ('subject_code', '/KDC_CD', 'STRING', 'KDC 주제 분류기호 — 강목 3자리(예: 813)', False, 5),
    ('language_code', '/LANG_CD', 'STRING', '본문 언어 코드(ISO 639-2, 예: kor)', False, 6),
    ('source_updated_at', '/LAST_UPDT_DT', 'STRING', '최종수정일시 — YYYY-MM-DD HH:MM:SS', False, 7),
]


def _id(kind: str) -> UUID:
    return uuid5(NAMESPACE_URL, "local-llm-sandbox/library-union-portal/search-library-title/" + kind)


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

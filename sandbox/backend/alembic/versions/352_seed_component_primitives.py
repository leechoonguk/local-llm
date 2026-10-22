"""seed component primitives

The json-render primitives the frontend registry implements - their props
schemas, slots and the descriptions the agent reads to choose one. A
primitive's props and slots are the registry's contract: an operator edits a
primitive's wording and `enabled`, never these.

Revision ID: 352
Revises: 351
"""

import uuid
from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "352"
down_revision: str | Sequence[str] | None = "351"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SEEDED_BY = "migration:352"

# Every primitive, as the catalog holds it: code, kind, description, props
# schema, slots, the result model a composite accepts, and whether it is offered.
PRIMITIVES: list[dict[str, Any]] = [
    {
        "code": "Accordion",
        "kind": "PRIMITIVE",
        "description": "제목을 누르면 본문이 펼쳐지는 절 목록. items 는 [{title, content}]. 기준규격 조항, 주의사항처럼 길고 선택적인 "
        "글에 쓴다. type multiple 이면 여럿을 함께 연다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "items": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {"title": {"type": "string"}, "content": {"type": "string"}},
                        "required": ["title", "content"],
                        "additionalProperties": False,
                    },
                },
                "type": {"type": "string", "enum": ["single", "multiple"]},
            },
            "required": ["items"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Alert",
        "kind": "PRIMITIVE",
        "description": "주의·안내 문구 상자. 결과가 없거나 조심할 점을 알릴 때 쓴다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "tone": {
                    "type": "string",
                    "enum": ["default", "info", "success", "warning", "error"],
                },
                "title": {"type": "string"},
                "text": {"type": "string"},
            },
            "required": ["text"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Avatar",
        "kind": "PRIMITIVE",
        "description": "이름의 머리글자를 동그라미에 보이고 옆에 이름을 쓴다 (저자·지점).",
        "props_schema": {
            "type": "object",
            "properties": {
                "src": {"type": "string"},
                "name": {"type": "string"},
                "size": {"type": "string", "enum": ["sm", "md", "lg"]},
            },
            "required": ["name"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Badge",
        "kind": "PRIMITIVE",
        "description": "상태를 한 단어로 보여주는 배지 (적합/부적합, 사용/중지).",
        "props_schema": {
            "type": "object",
            "properties": {
                "text": {},
                "tone": {
                    "type": "string",
                    "enum": ["default", "info", "success", "warning", "error"],
                },
            },
            "required": ["text"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "BarChart",
        "kind": "PRIMITIVE",
        "description": '범주별 값을 막대로 비교한다 - 순위와 구성 비교. data 는 {"$state": "/<ref>/data/items"} 로 순위 '
        '조회(group_by) 결과에 바인딩하고 xKey 는 "label", yKey 는 "value"(measure 가 없으면 건수). 목록 '
        "조회는 한 페이지뿐이라 그래프로 그리지 않는다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "data": {"readOnly": True},
                "xKey": {"type": "string"},
                "yKey": {"type": "string"},
                "height": {"type": "integer", "minimum": 160, "maximum": 480},
            },
            "required": ["data", "xKey", "yKey"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Card",
        "kind": "PRIMITIVE",
        "description": "제목이 있는 카드. 관련된 내용을 한 덩어리로 보여줄 때 쓴다.",
        "props_schema": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "description": {"type": "string"}},
            "required": [],
            "additionalProperties": False,
        },
        "slots": ["default"],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Carousel",
        "kind": "PRIMITIVE",
        "description": "제목과 설명 한 줄짜리 카드 몇 장. 넓은 화면에서는 카드가 줄을 바꿔 모두 보이고, 휴대폰에서는 한 장씩 밀어 넘긴다. items 는 "
        "[{title, description}] - 직접 쓴 제목과 설명(보고서의 권고 몇 가지 같은). 조회한 행은 여기에 옮겨 적지 않고 "
        "Table 로 바인딩한다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "items": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "title": {"type": "string"},
                            "description": {"type": "string"},
                        },
                        "required": [],
                        "additionalProperties": False,
                    },
                }
            },
            "required": ["items"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Collapsible",
        "kind": "PRIMITIVE",
        "description": "제목 한 줄 아래에 자식을 접어 둔다. 요약 아래의 전체 목록처럼 대부분이 건너뛸 부분에 쓴다. defaultOpen 이 true 면 "
        "펼친 채로 보인다.",
        "props_schema": {
            "type": "object",
            "properties": {"title": {"type": "string"}, "defaultOpen": {"type": "boolean"}},
            "required": ["title"],
            "additionalProperties": False,
        },
        "slots": ["default"],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Divider",
        "kind": "PRIMITIVE",
        "description": "답의 두 부분 사이의 구분선. label 을 주면 선 위에 짧은 말을 얹는다.",
        "props_schema": {
            "type": "object",
            "properties": {"label": {"type": "string"}},
            "required": [],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Grid",
        "kind": "PRIMITIVE",
        "description": "자식을 같은 너비의 열로 놓는다 (columns 1~6, 폰에서는 1열). Metric 여러 개, Card 여러 개를 나란히 둘 때 "
        "쓴다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "columns": {"type": "integer", "minimum": 1, "maximum": 6},
                "gap": {"type": "integer", "minimum": 0, "maximum": 6},
            },
            "required": [],
            "additionalProperties": False,
        },
        "slots": ["default"],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Heading",
        "kind": "PRIMITIVE",
        "description": "제목 텍스트 (level 1~4). 보고서의 개요·발견·추이·권고 같은 절 제목에 쓴다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "text": {"type": "string"},
                "level": {"type": "integer", "minimum": 1, "maximum": 4},
            },
            "required": ["text"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Image",
        "kind": "PRIMITIVE",
        "description": "URL 의 그림, 없으면 alt 를 적은 자리. 이 데이터에는 그림이 없으므로 src 를 지어내지 않는다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "src": {"type": "string"},
                "alt": {"type": "string"},
                "width": {"type": "integer", "minimum": 16, "maximum": 1200},
                "height": {"type": "integer", "minimum": 16, "maximum": 1200},
            },
            "required": ["alt"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "KeyValue",
        "kind": "PRIMITIVE",
        "description": "레코드 하나의 사실을 항목·값 쌍으로 보인다 (서지 하나, 지점 하나) - 조회 결과가 1건이거나 상세를 읽었을 때. value 는 "
        '{"$state": "/<ref>/data/items/0/<필드>"} 로 행의 필드에 바인딩하고 key 에 그 필드 이름을 적으면 날짜가 '
        "날짜로 읽힌다. 행 하나짜리 표 대신 쓴다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "items": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "label": {"type": "string"},
                            "value": {},
                            "key": {"type": "string"},
                        },
                        "required": ["label", "value"],
                        "additionalProperties": False,
                    },
                },
                "columns": {"type": "integer", "minimum": 1, "maximum": 3},
            },
            "required": ["items"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "LineChart",
        "kind": "PRIMITIVE",
        "description": "시간에 따른 추이를 선으로 그린다. data 는 연도·연월로 묶은(group_by 가 *_year 또는 *_month) 순위 조회 결과에 "
        '바인딩하고 xKey 는 "key", yKey 는 "value". 목록 조회로 그리지 않는다.',
        "props_schema": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "data": {"readOnly": True},
                "xKey": {"type": "string"},
                "yKey": {"type": "string"},
                "height": {"type": "integer", "minimum": 160, "maximum": 480},
            },
            "required": ["data", "xKey", "yKey"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Link",
        "kind": "PRIMITIVE",
        "description": "누르면 가는 글자. href 가 / 로 시작하면 이 앱의 화면 (/library/title?title=… 처럼 필터를 붙일 수 있다), "
        "아니면 바깥 페이지.",
        "props_schema": {
            "type": "object",
            "properties": {"label": {"type": "string"}, "href": {"type": "string"}},
            "required": ["label", "href"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "List",
        "kind": "PRIMITIVE",
        "description": '항목을 한 줄씩 나열한다 (추천 이유, 주의점, 짧은 이름 목록). items 는 문자열 배열이거나 {"$state": '
        '"/<ref>/data/items"} 로 묶은 행이며, 행이면 textKey 로 읽을 필드("label")를 준다. 조회한 행은 여기가 '
        "아니라 Table 이다 - 이름만 보이면 조건으로 쓴 열이 안 보인다. ordered 가 true 면 번호를 붙인다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "items": {},
                "textKey": {"type": "string"},
                "ordered": {"type": "boolean"},
            },
            "required": ["items"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Metric",
        "kind": "PRIMITIVE",
        "description": '숫자 하나를 크게 보여주는 지표 (건수, 합계). value 는 {"$state": "/<ref>/total"} 처럼 결과의 수에 '
        "바인딩한다 - 숫자를 직접 쓰지 않는다. tone 으로 색을 준다: 부적합·회수 건수는 error, 적합은 success.",
        "props_schema": {
            "type": "object",
            "properties": {
                "label": {"type": "string"},
                "value": {"readOnly": True},
                "hint": {"type": "string"},
                "tone": {
                    "type": "string",
                    "enum": ["default", "info", "success", "warning", "error"],
                },
            },
            "required": ["label", "value"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "PieChart",
        "kind": "PRIMITIVE",
        "description": "전체가 여러 부분으로 어떻게 나뉘는지(구성)를 도넛으로 그린다 - 항목이 여섯 개 이하일 때. 'X 의 비율이 얼마냐'처럼 한 비율을 "
        '물으면 이것이 아니라 Progress 다. data 는 순위 조회(group_by) 결과에 바인딩하고 nameKey 는 "label", '
        'valueKey 는 "value". 목록 조회로 그리지 않는다.',
        "props_schema": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "data": {"readOnly": True},
                "nameKey": {"type": "string"},
                "valueKey": {"type": "string"},
                "height": {"type": "integer", "minimum": 160, "maximum": 480},
            },
            "required": ["data", "nameKey", "valueKey"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Popover",
        "kind": "PRIMITIVE",
        "description": "trigger 글자의 작은 버튼을 누르면 content 가 옆에 열린다. 긴 단서·정의에 쓴다.",
        "props_schema": {
            "type": "object",
            "properties": {"trigger": {"type": "string"}, "content": {"type": "string"}},
            "required": ["trigger", "content"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Progress",
        "kind": "PRIMITIVE",
        "description": "'전체 중 X 의 비율'을 물으면 이것 - 비율 하나를 막대로 보인다 (대출 가능 비율, 소장 지점 비율). value 와 max 는 두 "
        '건수에 바인딩한다 - 순위 조회의 한 그룹이면 value 는 그 그룹의 row_count, max 는 {"$state": '
        '"/<ref>/row_total"}. max 가 없으면 value 를 퍼센트로 읽는다. 여러 비율을 나란히 비교할 때는 Progress '
        "를 여러 개 쌓는다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "label": {"type": "string"},
                "value": {"readOnly": True},
                "max": {"readOnly": True},
                "tone": {
                    "type": "string",
                    "enum": ["default", "info", "success", "warning", "error"],
                },
            },
            "required": ["label", "value"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Skeleton",
        "kind": "PRIMITIVE",
        "description": "아직 오지 않은 것의 크기만큼의 회색 자리. width·height 는 CSS 길이.",
        "props_schema": {
            "type": "object",
            "properties": {
                "width": {"type": "string"},
                "height": {"type": "string"},
                "rounded": {"type": "boolean"},
            },
            "required": [],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Spinner",
        "kind": "PRIMITIVE",
        "description": "도는 표시와 옆의 한 마디. 기다리는 중임을 말할 때 쓴다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "size": {"type": "string", "enum": ["sm", "md", "lg"]},
                "label": {"type": "string"},
            },
            "required": [],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Stack",
        "kind": "PRIMITIVE",
        "description": "자식 요소를 세로(column) 또는 가로(row)로 쌓는 레이아웃. 여러 요소를 묶을 때 루트로 쓴다 - 보고서의 맨 바깥은 세로 "
        "Stack 하나다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "direction": {"type": "string", "enum": ["column", "row"]},
                "gap": {"type": "integer", "minimum": 0, "maximum": 6},
            },
            "required": [],
            "additionalProperties": False,
        },
        "slots": ["default"],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Table",
        "kind": "PRIMITIVE",
        "description": '행 목록 표. columns 는 [{key, label}], rows 는 {"$state": "/<ref>/data/items"} 로 '
        "조회 결과에 바인딩한다 - 행을 직접 쓰지 않는다. 추천·목록은 이것이다: columns 에 행을 알아보는 열(title·author "
        "같은)과 조건·정렬로 쓴 열을 넣는다. 10행씩 넘겨 보이므로 한 페이지(최대 50행)를 그대로 묶어도 된다. 순위 조회 결과를 순위표로 "
        "보일 때도 쓴다. total 은 서버가 그 결과의 전체 건수로 채운다 - 묶인 행이 전체의 일부면 표가 그렇게 말한다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "columns": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {"key": {"type": "string"}, "label": {"type": "string"}},
                        "required": ["key", "label"],
                        "additionalProperties": False,
                    },
                },
                "rows": {"readOnly": True},
                "empty": {"type": "string"},
                "total": {"type": "integer", "minimum": 0, "readOnly": True},
                "query": {"type": "object", "readOnly": True},
            },
            "required": ["columns", "rows"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Tabs",
        "kind": "PRIMITIVE",
        "description": "탭마다 자식 하나 - 첫 자식이 첫 탭 아래에 보인다. tabs 는 [{label, value}], defaultValue 는 처음 열 "
        "탭의 value. 표·그래프·사실처럼 한 답의 여러 보기를 한 높이에 둘 때 쓴다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "tabs": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {"label": {"type": "string"}, "value": {"type": "string"}},
                        "required": ["label", "value"],
                        "additionalProperties": False,
                    },
                },
                "defaultValue": {"type": "string"},
            },
            "required": ["tabs"],
            "additionalProperties": False,
        },
        "slots": ["default"],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Text",
        "kind": "PRIMITIVE",
        "description": "본문 텍스트 한 단락. 보고서의 해석·권고 문장은 이것으로 쓴다.",
        "props_schema": {
            "type": "object",
            "properties": {
                "text": {"type": "string"},
                "tone": {"type": "string", "enum": ["default", "secondary"]},
            },
            "required": ["text"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
    {
        "code": "Tooltip",
        "kind": "PRIMITIVE",
        "description": "text 에 마우스를 올리거나 휴대폰에서 탭하면 content 가 보인다. 용어 한 마디의 풀이에 쓴다.",
        "props_schema": {
            "type": "object",
            "properties": {"text": {"type": "string"}, "content": {"type": "string"}},
            "required": ["text", "content"],
            "additionalProperties": False,
        },
        "slots": [],
        "spec": None,
        "accepts": None,
        "enabled": True,
    },
]


def upgrade() -> None:
    """Seed every primitive the registry draws."""
    component = sa.table(
        "component",
        sa.column("id", sa.Uuid()),
        sa.column("code", sa.String()),
        sa.column("kind", sa.String()),
        sa.column("description", sa.String()),
        sa.column("props_schema", sa.JSON()),
        sa.column("slots", sa.JSON()),
        sa.column("spec", sa.JSON(none_as_null=True)),
        sa.column("accepts", sa.String()),
        sa.column("enabled", sa.Boolean()),
        sa.column("created_by", sa.String()),
        sa.column("updated_by", sa.String()),
    )
    op.bulk_insert(
        component,
        [
            {"id": uuid.uuid4(), **row, "created_by": SEEDED_BY, "updated_by": SEEDED_BY}
            for row in PRIMITIVES
        ],
    )


def downgrade() -> None:
    """Remove the rows this revision made."""
    component = sa.table("component", sa.column("created_by", sa.String()))
    op.execute(component.delete().where(component.c.created_by == SEEDED_BY))

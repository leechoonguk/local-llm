# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence
from typing import Any, get_args, get_origin

from app.agent.reads.tool import PAGING_ARGUMENTS, PATH_PARAM, SOURCE_SENTENCE, Tool
from app.agent.registry import DOMAIN
from app.engine.glossary import LABELS, VALUE_LABELS, describe_name
from app.engine.query import (
    TIME_SHAPE_OF,
    TIME_SHAPES,
    Aggregate,
    Column,
    Entity,
    RankRow,
    Role,
    rank_sort_literal,
)
from app.engine.relations import Edge


# ============================================================
# Constants
# ============================================================

# A query entity reaches the model as three tools, not three per entity. Each
# entity keeps its declared `Tool`s - the search, the ranking and the facets
# its routes serve (rule://backend-query) - but they are not offered one by
# one: 17 entities' schemas were twice the prompt the chat could carry
# (measured 2026-09-29: 28 tools, 71,508 characters of schema per call). The
# model is offered `query_entity` (a page, or with `group_by` a ranking),
# `entity_facets` (a select's values) and `describe_entities` (what an entity
# can be asked by), and the prompt indexes the entities, one line each.

#: The bound read: rows of an entity, or with `group_by` its ranking.
QUERY_TOOL_NAME = "query_entity"
#: The bound read along an edge: from one row (by id) the rows an edge reaches.
RELATED_TOOL_NAME = "query_related"
#: The lookup: the values an entity's selects offer.
FACETS_TOOL_NAME = "entity_facets"
#: The control tool: an entity's filters, sort keys, groups, measures and row fields.
ENTITIES_TOOL_NAME = "describe_entities"

# An entity route as a tool declares it: `GET /agent/<domain>/<entity>/`, `/rank`, `/facets`.
ENTITY_ENDPOINT = re.compile(rf"^GET {re.escape(DOMAIN.api_prefix)}/([a-z-]+)/(rank|facets)?$")
# An edge route: `GET /agent/<domain>/<entity>/{<domain>_<entity>_id}/<edge>` -
# one segment past the id, so a composed detail (`/labels/printed`) is no edge.
EDGE_ENDPOINT = re.compile(
    rf"^GET {re.escape(DOMAIN.api_prefix)}/([a-z-]+)/\{{{DOMAIN.name}_[a-z_]+_id\}}/([a-z-]+)$"
)

# The codes of a closed vocabulary as the screens word them (`ACTIVE` → 영업중,
# `inspection_failure` → 검사부적합): prose never spells one. Measured:
# "(status=ACTIVE)", "inspection_failure(검사부적합)" reached the reader. A
# code under four letters (`N`, `sum`) is an ordinary word as often as a code.
CODE_WORDS = {
    code: label
    for labels in VALUE_LABELS.values()
    for code, label in labels.items()
    if len(code) >= 4
}

# The arguments `query_entity` passes through beside the entity and its conditions.
PASSED_ARGUMENTS = (*PAGING_ARGUMENTS, "group_by", "measure", "aggregate")

# One condition as the model writes it: `title~역사`, `copy_count>=2`,
# `category_major_name=육류`, `report_date>=20250101`. Every narrowing is one
# of these - measured on gemini-3.1-flash-lite, handed a `where` for numbers
# and a separate list for the rest, the model wrote `category_major_name=
# 식육제품류` into `where` anyway; so `where` is where every condition goes, and
# the route sorts each into the parameter its column's role takes. A value
# never opens with an operator's symbol: measured on oMLX Qwen3.6-35B,
# `business_name~=명가유업` read as `~` and the value `=명가유업` matched no
# row four times running, where refused it would have been rewritten once.
CONDITION = re.compile(r"^\s*([a-z][a-z0-9_]*)\s*(<=|>=|=|<|>|~)\s*(?![<>=~])(.+?)\s*$")

# The operators each role takes, as `describe_entities` states them.
ROLE_OPERATORS: dict[Role, str] = {
    "text": "~ (포함)",
    "exact": "= (정확히, 여러 값이면 같은 열을 여러 번)",
    "year": "= (YYYY, 여러 값이면 여러 번) 또는 >= <= > < (그 해부터·까지)",
    "month": "= (YYYYMM, 여러 값이면 여러 번) 또는 >= <= > < (그 달부터·까지)",
    "date": ">= <= = (YYYYMMDD, = 는 그날 하루)",
    "stamp": "",
    "flag": "= true 또는 false",
}

# What an `all_of` exact column takes instead: the row's list holds every value asked.
ALL_OF_OPERATOR = "= (정확히, 여러 값이면 모두 가진 행 - 같은 열을 여러 번)"

# The operator a column's role takes, as the index marks each condition column -
# measured on gemini-3.1-flash-lite: given the names alone, the model wrote
# `judgment=부적합` on a text column and `record_year>=2025` on a year, each a
# refused call before the right one. One glyph per name says it on the index line.
ROLE_GLYPHS: dict[Role, str] = {
    "text": "~",
    "exact": "=",
    "year": "=≥≤",
    "month": "=≥≤",
    "date": "≥≤",
    "flag": "=",
}

# The operators each role takes, as a refused condition is offered back
# rewritten with each (`route`'s options): measured on gemini-3.1-flash-lite,
# `allergen_name~우유` was refused with "= 를 쓴다" in the problem's sentence
# and the model went to another entity instead of writing `allergen_name=우유`;
# an option is the very string to put in `where`.
# A time key compares as a value or as a bound, the value first.
TIME_SYMBOLS = ("=", ">=", "<=", ">", "<")

ROLE_SYMBOLS: dict[Role, tuple[str, ...]] = {
    "text": ("~",),
    "exact": ("=",),
    "year": TIME_SYMBOLS,
    "month": TIME_SYMBOLS,
    "date": (">=", "<=", "="),
    "number": (">=", "<=", ">", "<", "="),
    "flag": ("=",),
}

# A sort as a model tends to write it: the column and its direction in one
# word - `recorded_date desc`. Measured: refused, then written again apart.
SORT_WITH_ORDER = re.compile(r"^\s*([a-z][a-z0-9_]*)\s+(asc|desc)\s*$", re.IGNORECASE)

# A ranking's row, whatever the entity - read off `engine/query.py`'s `RankRow`.
RANK_ROW_FIELDS = tuple(RankRow.model_fields)

# What a ranking sorts by - read off `engine/query.py`'s `rank_sort_literal`.
RANK_SORTS: tuple[str, ...] = get_args(rank_sort_literal())

# The description carries worked calls: measured on gemini-3.1-flash-lite, a
# rule that said "사용자가 말하지 않은 분류로 거르지 않는다" was read past and
# the call added `category_major_name=육류` to "돼지고기 제품", which dropped
# the processed products the answer was about. An example of the call the
# question takes is what a small model follows (LangChain, "influencing tool
# usage").
QUERY_DESCRIPTION = (
    "조회 엔티티의 행 한 페이지를 읽는다. 조건은 모두 where 에 '열 연산자 값'으로 쓴다. "
    "group_by 를 주면 그 값별로 접은 순위가 된다 "
    f"(각 항목은 {{{', '.join(RANK_ROW_FIELDS)}}}, row_total 은 접힌 전체 행 수). "
    "결과는 /state/<ref> 에 묶이고 너는 요약만 본다. 처음 쓰는 엔티티는 "
    f"{ENTITIES_TOOL_NAME} 로 조건·sort·group_by·measure 에 쓸 열을 먼저 본다. "
    "조건은 사용자가 말한 것만 쓴다. "
    f"{DOMAIN.query_examples}"
)
RELATED_DESCRIPTION = (
    "조회한 행 하나(id)에서 엣지를 따라 이어진 행들을 읽는다 - "
    f"{DOMAIN.related_example}. 결과는 {QUERY_TOOL_NAME} 처럼 /state/<ref> 에 묶인다. "
    "where·sort 는 이어진 엔티티의 열로 쓴다."
)
FACETS_DESCRIPTION = (
    "조회 엔티티의 선택 필터에 넣을 값 목록을 본다. 결과가 너에게 바로 오고 화면에는 "
    "묶이지 않는다. 정확일치 필터 값은 여기서 받은 값을 그대로 넣는다."
)
ENTITIES_DESCRIPTION = (
    "조회 엔티티마다 where 조건에 쓸 열(뜻·연산자·값의 출처), sort 열, group_by 값, "
    "measure 숫자 열, 행의 필드를 본다. 쓸 엔티티를 모두 넣어 한 번 부른다 - 데이터 툴과 "
    "같은 차례에 함께 부른다."
)


# ============================================================
# Classes
# ============================================================


class EntityCatalog:
    """The declared tools of every query entity, offered to the model as three.

    Built over a turn's tools: each entity's search, ranking and facets tool
    is found by its endpoint, so a new entity's routes and tools are all it
    takes - nothing here lists one.
    """

    def __init__(self, tools: Iterable[Tool]) -> None:
        self.declared: dict[str, Entity] = {entity.name: entity for entity in DOMAIN.entities}
        names = set(self.declared)
        self.tools: dict[str, dict[str, Tool]] = {}
        # Each entity's declared edges by name (`EDGES`), and the tool each is walked by:
        # `edges["item_report"]["ingredients"]`. A route one segment past an id
        # that is no declared edge (`/declarations`) stays a tool of its own.
        self.declared_edges: dict[str, dict[str, tuple[Edge, Entity]]] = {}
        for source, edge, target in DOMAIN.edges:
            self.declared_edges.setdefault(source.name, {})[edge.name] = (edge, target)
        self.edges: dict[str, dict[str, Tool]] = {}
        for tool in tools:
            matched = ENTITY_ENDPOINT.match(tool.endpoint)
            entity = None if matched is None else matched.group(1).replace("-", "_")
            if matched is not None and entity in names:
                # Keyed by the route, not the kind: a list may be a lookup
                # (the raw material registry is searched for a value).
                route = {None: "search", "rank": "rank", "facets": "lookup"}[matched.group(2)]
                self.tools.setdefault(entity, {})[route] = tool
                continue
            edged = EDGE_ENDPOINT.match(tool.endpoint)
            source = None if edged is None else edged.group(1).replace("-", "_")
            name = None if edged is None else edged.group(2).replace("-", "_")
            if source is not None and name in self.declared_edges.get(source, {}):
                self.edges.setdefault(source, {})[str(name)] = tool

    def entities(self) -> list[str]:
        return sorted(self.tools)

    def concrete(self) -> set[str]:
        """The declared tool names the four stand for - never offered one by one."""
        kinds = (*self.tools.values(), *self.edges.values())
        return {tool.name for tools in kinds for tool in tools.values()}

    def read_by(self, tool: Tool) -> Entity | None:
        """The entity whose query `tool` reads with: its own route's, or an edge's target.

        None for a route of its own (a product's declarations, its similar
        products), which no entity query answers.
        """
        for entity, routes in self.tools.items():
            if any(declared is tool for declared in routes.values()):
                return self.declared[entity]
        for source, edges in self.edges.items():
            for name, walked in edges.items():
                if walked is tool:
                    return self.declared_edges[source][name][1]
        return None

    def rows_of(self, tool: Tool) -> Entity | None:
        """The entity whose rows `tool` answers: what it reads by, else whose row model it extends.

        A route of its own answers no entity's rows (a product's declarations)
        unless its rows are an entity's own row model or a subclass of it (a
        product's similar products), which carry the row's `id` and open as
        its record.
        """
        entity = self.read_by(tool)
        if entity is not None:
            return entity
        for name, routes in self.tools.items():
            search = routes.get("search")
            if search is not None and issubclass(tool.item_model, search.item_model):
                return self.declared[name]
        return None

    def edge_of(self, tool: Tool) -> Edge | None:
        """The edge `tool` walks from one row of its source, or None for a tool that walks none."""
        for source, edges in self.edges.items():
            for name, walked in edges.items():
                if walked is tool:
                    return self.declared_edges[source][name][0]
        return None

    def entity_name(self, entity: Entity) -> str:
        """An entity in a reader's words: the head of its search tool's purpose (`제품`, `업소`)."""
        return self.tools[entity.name]["search"].purpose.split(" - ")[0].strip()

    def reader_words(self) -> dict[str, str]:
        """Each database name a reader is never shown, with the words to write instead.

        The glossary's every compound name (`business_name` → 업소명), each
        compound entity name (`item_report` → 제품) and each code the screens
        word (`ACTIVE` → 영업중) - what a screen's prose is held to. A one-word
        entity name (`label`) is an ordinary word too often to refuse.
        """
        fields = {name: label for name, label in LABELS.items() if "_" in name}
        entities = {
            name: self.entity_name(self.declared[name]) for name in self.tools if "_" in name
        }
        return {**fields, **entities, **CODE_WORDS}

    def aliases(self) -> dict[str, str]:
        """Each entity tool as the model reaches it, for a schema that names a value's source."""
        called = {
            "search": f'{QUERY_TOOL_NAME}(entity="{{entity}}")',
            "rank": f'{QUERY_TOOL_NAME}(entity="{{entity}}", group_by)',
            "lookup": f'{FACETS_TOOL_NAME}(entity="{{entity}}")',
        }
        return {
            tool.name: called[route].format(entity=entity)
            for entity, kinds in self.tools.items()
            for route, tool in kinds.items()
        }

    def index(self) -> list[str]:
        """The prompt's line per entity: what its rows are, and the names it filters by.

        The names without their meanings: measured on gemini-3.1-flash-lite, an
        index of purposes alone was read as "no name filter" - asked for pork
        products high in protein, the model filtered 영양성분 by protein only,
        described the entity after the fact and still left the name column out.
        The groups too: a ranking by `business_name` of 생산실적 was refused
        twice before the model found `license_no`, and the turn ran out of calls.
        A column another entity's rows fill (생산실적's `ingredient_material_name`
        is the 원재료 등록부's name) says so: measured, asked for the top 원재료
        user's production, the model ranked the users and the producers apart
        and could not join them - the one narrowing that joins them was a name
        among forty. A closed vocabulary the screens word (`status`, a
        record's kind and verdict) is listed with its words: measured on the
        chat, given `status=` alone the model wrote `business_state~영업중`
        (0 rows) and `record_kind=회수` (refused) before the codes.
        """
        by_table = {declared.model.__tablename__: name for name, declared in self.declared.items()}
        lines = []
        for entity in self.entities():
            # Every entity has its three: each route has a tool (`check-backend-agent`).
            search = self.tools[entity]["search"]
            columns = self.declared[entity].columns()
            named = ", ".join(
                f"{c.name}{ROLE_GLYPHS[c.role]}{_vocabulary(c)}{_crossed(c, by_table)}"
                for c in columns
                if c.role not in ("number", "stamp")
            )
            numbers = sum(1 for c in columns if c.role == "number")
            counted = f" / 숫자 열 {numbers}개" if numbers else ""
            groups = ", ".join(self.declared[entity].groups)
            # `notes` are facts about the rows (a coverage caveat) - the index is
            # where the model reads what an entity is, so they stand beside it.
            about = " ".join([search.purpose, *search.notes])
            declared_edges = self.declared_edges.get(entity, {}).items()
            edges = ", ".join(f"{name}→{target.name}" for name, (_, target) in declared_edges)
            edged = f" / 엣지: {edges}" if edges else ""
            lines.append(
                f"- {entity}: {about} [조건 열: {named}{counted} / group_by: {groups}{edged}]"
            )
        return lines

    def describe(self, entities: Sequence[str]) -> dict[str, Any]:
        """What each named entity can be asked by; a name no entity has is named back."""
        described: dict[str, Any] = {}
        for entity in dict.fromkeys(entities):
            kinds = self.tools.get(entity)
            if kinds is None or "search" not in kinds:
                continue
            search = kinds["search"]
            aliases = self.aliases()
            columns = self.declared[entity].columns()
            numbers = [column.name for column in columns if column.role == "number"]
            entry: dict[str, Any] = {
                "conditions": self._conditions(search, columns, aliases),
                "sort": search.sort_keys(),
                "row_fields": search.item_fields(),
            }
            if numbers:
                entry["numbers"] = f"{', '.join(numbers)} - >= <= > < ="
            if (rank := kinds.get("rank")) is not None:
                ranked = rank.input_schema(aliases)["properties"]
                entry["ranking"] = " ".join([rank.purpose, *rank.notes])
                entry["group_by"] = ranked["group_by"]["description"]
                if "measure" in ranked:
                    entry["measure"] = ranked["measure"]["description"]
            entry["edges"] = [
                {"name": name, "target": target.name, "many": edge.many}
                for name, (edge, target) in self.declared_edges.get(entity, {}).items()
            ]
            described[entity] = entry
        unknown = [entity for entity in dict.fromkeys(entities) if entity not in described]
        answer: dict[str, Any] = {"entities": described}
        if unknown:
            answer |= {"unknown": unknown, "known": self.entities()}
        return answer

    def route(
        self, entity: str, arguments: dict[str, Any]
    ) -> tuple[Tool, dict[str, Any], list[str], list[str]] | None:
        """The declared tool a `query_entity` call is, and its arguments as that tool takes them.

        Each `where` condition goes to the parameter its column's role takes:
        a number stays a `where` clause, a fragment (`~`) the text filter, an
        exact value (`=`) one more value of its select, a day bound (`>=`,
        `<=`) the column's `_from` or `_to`. A condition naming no column, or
        with an operator its role does not take, is a problem named back -
        never guessed into another match: `식품유형~과자` read as an exact
        `과자` would quietly answer a different question. So is a second
        condition on a parameter that takes one value: measured on oMLX
        Qwen3.6-35B, `raw_material_code=…000` and `=…001` reached the tool as
        the last alone, and the answer counted one code's rows as both's.
        """
        kinds = self.tools.get(entity, {})
        tool = kinds.get("rank" if arguments.get("group_by") else "search")
        if tool is None:
            return None
        ranked = tool is kinds.get("rank")
        return (tool, *self._placed_arguments(tool, entity, arguments, ranked=ranked))

    def route_related(
        self, entity: str, edge: str, arguments: dict[str, Any]
    ) -> tuple[Tool, dict[str, Any], list[str], list[str]] | None:
        """The edge tool a `query_related` call is, its arguments as the target's list takes them.

        The row the edge is walked from is the tool's path parameter, filled by
        `id`; every condition and the sort are the target entity's, placed as
        `route` places them. An entity with no such edge is None - the caller
        names the edges there are.
        """
        tool = self.edges.get(entity, {}).get(edge)
        if tool is None:
            return None
        _, target = self.declared_edges[entity][edge]
        placed, problems, options = self._placed_arguments(tool, target.name, arguments)
        [path_id] = PATH_PARAM.findall(tool.endpoint)
        placed[path_id] = arguments.get("id")
        return tool, placed, problems, options

    def edge_names(self, entity: str) -> list[str]:
        """The edges an entity's rows can be walked along, by name."""
        return sorted(self.edges.get(entity, {}))

    def facets(self, entity: str) -> Tool | None:
        return self.tools.get(entity, {}).get("lookup")

    def query_schema(self) -> dict[str, Any]:
        """What `query_entity` takes - the same schema in every turn, `continues` included.

        Never required: its default (false) is a new question, which most are.
        Measured on oMLX Qwen3.6-35B (conversation agent-eval-1791176299965): the
        first question of a conversation sent no `continues`, and the refusal
        cost a 14 s model call; required once a subject was held, it cost five
        refused calls more over twenty questions (chatx quality probe,
        2026-10-07). Declared even with nothing held - a call that continues
        no subject carries nothing - because a tool's schema is part of every
        request's prefix: left out of a first turn and offered in the next, it
        changed the `tools` every replayed thinking block was made under
        (conversation 9ca9c4a4).
        """
        schema: dict[str, Any] = {
            "type": "object",
            "properties": {
                "entity": {
                    "type": "string",
                    "enum": self.entities(),
                    "description": "읽을 엔티티 - 색인의 이름",
                },
                "where": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": (
                        "조건 목록, 각 '열 연산자 값' - 모두 만족하는 행만. 글자 열은 ~ (포함), "
                        "선택 열은 = (여러 값이면 같은 열을 여러 번), "
                        "목록 열은 여러 값이면 모두 가진 행, "
                        "숫자 열은 >= <= > < =, "
                        "날짜 열은 >= <= = (YYYYMMDD), 연도 열은 YYYY, 월 열은 YYYYMM (202501). "
                        f"예: {DOMAIN.where_example}. 열은 인덱스의 조건 열"
                    ),
                },
                "group_by": {
                    "type": "string",
                    "description": "주면 이 값별로 접은 순위가 된다 (describe 의 group_by)",
                },
                "measure": {
                    "type": "string",
                    "description": "순위에서 접을 숫자 열 - 없으면 건수",
                },
                "aggregate": {
                    "type": "string",
                    "enum": list(get_args(Aggregate)),
                    "description": "measure 를 접는 방법 - 없으면 sum",
                },
                "sort": {
                    "type": "string",
                    "description": "목록은 sort 열, 순위는 key·row_count·value",
                },
                "order": {
                    "type": "string",
                    "enum": ["asc", "desc"],
                    "description": "sort 의 방향 - 없으면 desc",
                },
                "limit": {
                    "type": "integer",
                    "minimum": 1,
                    "description": "한 페이지의 행 수 - 최대 50, 없으면 20",
                },
                "continues": {
                    "type": "boolean",
                    "description": (
                        "이 질문이 지금 주제를 잇는가 - 앞을 가리키거나('거기서', '그중') "
                        "앞 결과에서 고른 것을 물으면 true: 서버가 지금 주제의 조건을 함께 건다. "
                        "새 주제면 보내지 않는다(false)"
                    ),
                },
            },
            "required": ["entity"],
        }
        return schema

    def related_schema(self) -> dict[str, Any]:
        """What `query_related` takes: a row of an entity, the edge, the target's conditions."""
        query = self.query_schema()["properties"]
        return {
            "type": "object",
            "properties": {
                "entity": {
                    "type": "string",
                    "enum": sorted(self.edges),
                    "description": "출발 행의 엔티티 - 색인의 이름",
                },
                "id": {
                    "type": "string",
                    "description": "출발 행의 id - 앞선 결과의 id 값 그대로",
                },
                "edge": {
                    "type": "string",
                    "description": "따라갈 엣지 이름 - 색인의 '엣지:' 또는 describe 의 edges",
                },
                "where": {
                    **query["where"],
                    "description": (
                        f"이어진 엔티티의 조건 목록 - {QUERY_TOOL_NAME} 의 where 와 같은 꼴"
                    ),
                },
                "sort": {"type": "string", "description": "이어진 엔티티의 sort 열"},
                "order": query["order"],
                "limit": query["limit"],
            },
            "required": ["entity", "id", "edge"],
        }

    def facets_schema(self) -> dict[str, Any]:
        entities = [entity for entity in self.entities() if "lookup" in self.tools[entity]]
        return {
            "type": "object",
            "properties": {
                "entity": {
                    "type": "string",
                    "enum": entities,
                    "description": "선택 값을 볼 엔티티 - 색인의 이름",
                }
            },
            "required": ["entity"],
        }

    def describe_schema(self) -> dict[str, Any]:
        return {
            "type": "object",
            "properties": {
                "entities": {
                    "type": "array",
                    "items": {"type": "string", "enum": self.entities()},
                    "description": "조건·sort·group_by·measure 열을 볼 엔티티들 - 색인의 이름",
                }
            },
            "required": ["entities"],
        }

    def _placed_arguments(
        self, tool: Tool, entity: str, arguments: dict[str, Any], *, ranked: bool = False
    ) -> tuple[dict[str, Any], list[str], list[str]]:
        """The call's arguments as `tool` takes them, with each refused condition's reason.

        A closed vocabulary's word is read as its code (`status=영업중` is
        `ACTIVE`), and a flag whose declared default narrows is sent off unless
        a condition sets it (`_whole_flags`).
        """
        columns = {c.name: c for c in self.declared[entity].columns()}
        roles: dict[str, Role] = {name: column.role for name, column in columns.items()}
        fields = tool.filter_model.model_fields
        flat: dict[str, Any] = {
            key: value for key, value in arguments.items() if key in PASSED_ARGUMENTS
        }
        if (sorted_with := SORT_WITH_ORDER.match(str(flat.get("sort") or ""))) is not None:
            flat["sort"], flat["order"] = sorted_with.group(1), sorted_with.group(2).lower()
        problems: list[str] = []
        # What a refused condition may be instead: the same condition with an
        # operator its column takes, or the entity's condition columns.
        options: list[str] = []
        if ranked:
            problems.extend(self._ranked(entity, flat, roles))
        clauses = arguments.get("where") or []
        # A one-value parameter's condition, by the clause that set it.
        single: dict[str, str] = {}
        # A bare string never gets here: `TypedArguments` refuses it by path.
        for clause in clauses:
            matched = CONDITION.match(str(clause))
            if matched is None:
                problems.append(f"{clause!r}: '열 연산자 값' 꼴이 아니다 (예: title~역사)")
                continue
            name, operator, value = matched.groups()
            role = roles.get(name)
            values = columns[name].values if role == "exact" else None
            value, unvalued = _valued(name, operator, value, role, values)
            if unvalued:
                problems.append(unvalued)
                options.extend(f"{name}={code}" for code in values or ())
                continue
            placed = None if role is None else _placed(role, name, operator, value)
            if placed is None:
                problems.append(_misplaced(entity, name, operator, role))
                options.extend(_instead(name, value, role, roles))
                continue
            for field, typed in placed:
                if field == "where" or (
                    field in fields and get_origin(fields[field].annotation) is list
                ):
                    flat.setdefault(field, []).append(typed)
                elif field in single:
                    problems.append(
                        f"{clause!r}: {field} 는 값 하나만 받는다 - {single[field]!r} 와 함께 "
                        "보낼 수 없다. 하나만 쓰거나 값마다 따로 부른다"
                    )
                else:
                    flat[field] = typed
                    single[field] = str(clause)
        unasked = [name for name in _whole_flags(columns.values()) if name not in flat]
        flat |= {name: False for name in unasked if name in fields}
        return flat, problems, options

    def _ranked(self, entity: str, flat: dict[str, Any], roles: dict[str, Role]) -> list[str]:
        """A ranking's own arguments settled in place: its sort, its group, its measure.

        Each problem is named back before the tool's own refusal would, with
        what there is: measured, `business_name` was asked twice before
        `license_no` was found and the turn ran out of calls; a count asked
        for as `measure: report_kind` was refused with the numbers alone.
        """
        problems: list[str] = []
        if flat.get("sort") not in (None, *RANK_SORTS):
            # A ranking sorts by its folded number; `sum`, `count` or the measure's
            # own name is that number asked for by another word.
            flat["sort"] = "row_count" if flat["sort"] == "count" else "value"
        groups = self.declared[entity].groups
        if (group := flat.get("group_by")) is not None and group not in groups:
            problems.append(_ungrouped(str(group), groups, roles))
            flat.pop("group_by")
        numbers = [name for name, role in roles.items() if role == "number"]
        if (measure := flat.get("measure")) is not None and measure not in numbers:
            problems.append(_unmeasured(str(measure), numbers))
            flat.pop("measure")
        return problems

    def _conditions(
        self, search: Tool, columns: Sequence[Column], aliases: dict[str, str]
    ) -> dict[str, str]:
        """Each condition column: the glossary's wording, how its role compares, where from.

        The one description a field has, as the OpenAPI schema says it - label
        and note - with the operators its role takes and, for a whole value,
        the call whose results carry it.
        """
        sources = {source.field: source for source in search.sources}
        conditions: dict[str, str] = {}
        for column in columns:
            if column.role == "number" or not ROLE_OPERATORS[column.role]:
                continue
            operator = ALL_OF_OPERATOR if column.all_of else ROLE_OPERATORS[column.role]
            words = [describe_name(column.name) or column.name, operator]
            if (source := sources.get(column.name)) is not None:
                tool = aliases.get(source.tool, source.tool)
                words.append(SOURCE_SENTENCE.format(tool=tool, value=source.value))
            conditions[column.name] = " - ".join(words)
        return conditions


# ============================================================
# Functions
# ============================================================


def _valued(
    name: str, operator: str, value: str, role: Role | None, values: tuple[str, ...] | None
) -> tuple[str, str | None]:
    """A condition's value as its column takes it, or the problem why it takes none.

    A closed vocabulary's word is its code (`영업 중` → `ACTIVE`). A year, a
    month and a day are text of a fixed width: measured, `record_month>=01`
    read no row and `record_month>=1` every one, unsaid - so a value of
    another spelling is refused with the one it takes.
    """
    coded = value if not values or value in values else _coded(name, value, values)
    if values and coded is None:
        return value, _uncoded(name, value, values)
    value = coded or value
    shape = "YYYYMMDD" if role == "date" else TIME_SHAPE_OF.get(role) if role else None
    # A fragment `~` is no time condition at all - `_misplaced` says so.
    if shape is None or operator == "~" or re.match(TIME_SHAPES[shape][0], value):
        return value, None
    example = TIME_SHAPES[shape][1]
    return value, (
        f"{name}{operator}{value}: {name} 는 {shape} 꼴의 값이다 - "
        f"{name}{operator}{example} 처럼 쓴다"
    )


def _placed(role: Role, name: str, operator: str, value: str) -> list[tuple[str, str]] | None:
    """The parameters one condition sets, by its column's role; None: a role/operator misfit.

    A number stays a `where` clause (its caller keeps it); a day with `=` is
    the day both ways, so "보고일이 20250101" reads as asked.
    """
    if role == "number" and operator in ("<=", ">=", "<", ">", "="):
        return [("where", f"{name}{operator}{value}")]
    if role == "text" and operator in ("~", "="):
        return [(name, value)]
    if role in ("exact", "year", "month", "flag") and operator == "=":
        return [(name, value)]
    if role in ("year", "month") and operator in ("<=", ">=", "<", ">"):
        # A bound on a time key is the route's own `where` clause (engine/query.py).
        return [("where", f"{name}{operator}{value}")]
    if role == "date" and operator in (">=", ">", "="):
        bounds = [(f"{name}_from", value)]
        return [*bounds, (f"{name}_to", value)] if operator == "=" else bounds
    if role == "date" and operator in ("<=", "<"):
        return [(f"{name}_to", value)]
    return None


def _whole_flags(columns: Iterable[Column]) -> list[str]:
    """The flags whose declared default narrows - each read off by the agent unless asked.

    A screen about products leaves out the 1,555,193 safety records that name
    no product this database holds (`mapped`, on by default), and says so in
    its filter. The chat said nothing: measured on its question set, "가장 최근
    회수 기록" answered 187 recalls of 380 and missed the three newest, "2025년
    1~3월 수거검사 부적합" 15 of 133, and "2024년 부적합" 98 of 709 - a
    narrowing nobody asked for and no answer stated. The agent reads every row
    and narrows only by what a condition says.
    """
    return [column.name for column in columns if column.role == "flag" and column.default]


def _vocabulary(column: Column) -> str:
    """`ACTIVE(영업중)|CLOSED(폐업)` for a closed vocabulary the screens word; nothing else."""
    labels = VALUE_LABELS.get(column.name)
    if not column.values or labels is None:
        return ""
    return "|".join(f"{code}({labels[code]})" for code in column.values if code in labels)


def _coded(name: str, word: str, values: Sequence[str]) -> str | None:
    """The code a closed vocabulary's word stands for (`영업중` → `ACTIVE`), or None.

    Matched whole, spaces and case aside, against the code and each part of
    its label (`회수·판매중지` is `회수` and `판매중지`). Measured on the chat:
    `record_kind=회수` was refused and cost a model call to rewrite as
    `recall`, which the refusal's options already named.
    """
    spoken = "".join(word.split()).casefold()
    labels = VALUE_LABELS.get(name, {})
    for code in values:
        label = labels.get(code, "")
        words = {code, label, *label.split("·")}
        if spoken in {"".join(each.split()).casefold() for each in words if each}:
            return code
    return None


def _uncoded(name: str, word: str, values: Sequence[str]) -> str:
    """Why a word is no value of a closed vocabulary, with the values there are and their words."""
    labels = VALUE_LABELS.get(name, {})
    offered = ", ".join(f"{code}({labels[code]})" if code in labels else code for code in values)
    return f"{name}: {word!r} 는 값이 아니다 - {offered} 중 하나를 쓴다"


def _crossed(column: Column, by_table: dict[str, str]) -> str:
    """`←<entity>.<field>` for a column another entity's rows fill; nothing for the rest."""
    if column.source is None or "." not in column.source:
        return ""
    table, field = column.source.split(".", 1)
    return f"←{by_table.get(table, table)}.{field}"


def _ungrouped(group: str, groups: Sequence[str], roles: dict[str, Role]) -> str:
    """Why a `group_by` was not taken: the groups there are, and where a name goes."""
    offered = ", ".join(groups)
    if group in roles:
        return (
            f"group_by: {group} 은 조건 열이지 그룹이 아니다 - group_by 는 {offered} 중 하나. "
            "이름별 순위는 그 이름의 키 열로 묶으면 각 행의 label 이 이름이다"
        )
    return f"group_by: {group} 은 그룹이 아니다 - {offered} 중 하나"


def _unmeasured(measure: str, numbers: Sequence[str]) -> str:
    """Why a `measure` was not taken: the numbers there are, and that a count needs none."""
    offered = (
        f"measure 는 {', '.join(numbers)} 중 하나" if numbers else "이 엔티티에 숫자 열이 없다"
    )
    return f"measure: {measure} 은 숫자 열이 아니다 - {offered}. 건수·행 수는 measure 없이 센다"


def _instead(name: str, value: str, role: Role | None, roles: dict[str, Role]) -> list[str]:
    """What the refused condition may be written as: the model picks one and sends it."""
    if role is None:
        return [f"{column}{ROLE_GLYPHS.get(each, '')}" for column, each in roles.items() if each]
    return [f"{name}{symbol}{value}" for symbol in ROLE_SYMBOLS.get(role, ())]


def _misplaced(entity: str, name: str, operator: str, role: Role | None) -> str:
    """Why one condition was not placed, as the model can act on."""
    if role is None:
        return f"{name}: {entity} 의 조건 열이 아니다 - {ENTITIES_TOOL_NAME} 로 열을 본다"
    allowed = ROLE_OPERATORS.get(role) or "조건으로 쓰지 않는 열"
    if role == "number":
        allowed = ">= <= > < ="
    return f"{name}: 연산자 {operator} 를 쓰지 않는다 - {allowed}"

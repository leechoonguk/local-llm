# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from functools import cache
from typing import Annotated, Any, Literal, get_args, get_origin
from uuid import UUID

from pydantic import BaseModel, ConfigDict, ValidationInfo, create_model, field_validator

from app.agent.reads.api import AgentApi
from app.engine.glossary import LABELS, describe_name
from app.engine.query import WHERE, RankPage
from app.schemas.page import Page


# ============================================================
# Constants
# ============================================================

# One page is what a result holds - the store keeps it whole and an inspect
# reads it back, so the cap keeps both small. A chat answer is not a report.
TOOL_PAGE_MAX = 50
TOOL_PAGE_DEFAULT = 20

#: What a tool is for, and so where its result goes (rule://backend-agent, Tool Kinds).
#: `search` and `rank` answer rows a screen shows: the page is bound into
#: `/state` and the model sees an envelope. `lookup` and `detail` answer values
#: the model itself needs - a filter's exact value, one row's facts - so the
#: result is handed to the model and never bound.
ToolKind = Literal["search", "rank", "lookup", "detail"]
BOUND_KINDS: frozenset[ToolKind] = frozenset({"search", "rank"})

#: What each kind is for, as every tool of the kind tells the model in its own
#: description (`Tool.description`) and the prompt's entity index says of
#: search and rank - so a written rule says "a rank tool" and never keeps its
#: own list of names.
KIND_MEANINGS: dict[str, str] = {
    "search": "목록 한 페이지. 결과는 /state/<ref> 에 묶이고 너는 요약만 본다.",
    "rank": (
        "group_by 값별 합계·건수. 순위·합계·'X별 몇 개'·그래프는 이것으로 센다 - "
        "목록 한 페이지로 세거나 더하지 않는다. 결과는 /state/<ref> 에 묶인다. "
        "응답의 total 은 그룹 수, row_total 은 그 필터의 전체 행 수다. "
        "평균·합계·최대 같은 집계는 measure 와 aggregate 로 접는다."
    ),
    "lookup": ("정확일치 필터에 넣을 값을 찾는다. 결과가 너에게 바로 오고 화면에는 묶이지 않는다."),
    "detail": "결과의 id 로 한 행의 상세를 본다. 결과가 너에게 바로 온다.",
}

# A path parameter of an endpoint as FastAPI spells it: `{library_title_id}`.
PATH_PARAM = re.compile(r"\{(\w+)\}")

# The arguments a tool takes beside its filter model.
PAGING_ARGUMENTS = frozenset({"limit", "sort", "order"})

# The wording of what a tool's schema says beside a field's glossary meaning -
# spelled here once, so every tool tells the model the same thing the same way.
FRAGMENT_MATCH = "부분일치"
ANY_OF_MATCH = "정확히 일치, 여러 값이면 그중 하나"
SOURCE_SENTENCE = "{tool} 결과의 {value} 값을 그대로 넣는다 - 짐작한 값은 아무것도 찾지 못한다"
RANK_SENTENCE = (
    "각 항목은 {{{fields}}}. sort 를 주지 않으면 수치 큰 순, 연도·연월로 묶으면 시간순. "
    "total 은 그룹 수, row_total 은 모든 그룹의 행 수 합 - 전체 대비 비율의 전체, "
    '{{"$state":"/<ref>/row_total"}} 로 묶는다. years 는 연도 조건 없이 접은 순위가 걸친 '
    "첫 해와 마지막 해 - 합계는 그 기간의 누적이고, 화면에 묶으면 답 끝에 기간이 붙는다."
)
#: The one numeric-condition parameter a query entity takes (rule://backend-query).
WHERE_FIELD = "where"
WHERE_SENTENCE = (
    "열은 이 결과 모델의 숫자 열 이름(_count·_kg 처럼 단위가 붙은 열), "
    "값은 숫자. 조건이 여럿이면 모두 만족해야 한다 "
    '(예: 사본 2권 이상은 "copy_count>=2", 1톤 이상은 "weight_kg>=1000")'
)
#: Past this many options a select's labels are left out: the names carry their
#: unit (`copy_count`) and a long option list - the 157 columns one wide entity
#: held when this was measured - would be the prompt's largest line.
LABELLED_OPTIONS_MAX = 30
COLUMN_NAME_SENTENCE = "결과 모델의 열 이름 하나를 그대로 쓴다 (예: copy_count, latest_loan_count)"
#: A date range's two ends (rule://backend-query, `date`), said in words: the
#: regex the filter model holds them to is not offered to the provider.
RANGE_ENDS = {"_from": "이후 (YYYYMMDD, 그날 포함)", "_to": "이전 (YYYYMMDD, 그날 포함)"}


# ============================================================
# Classes
# ============================================================


class Paging(BaseModel):
    """The page a list tool is asked for; `sort` must be a key the endpoint sorts by."""

    model_config = ConfigDict(extra="forbid")

    limit: int = TOOL_PAGE_DEFAULT
    sort: str | None = None
    order: Literal["asc", "desc"] = "desc"

    @field_validator("sort")
    @classmethod
    def _offered(cls, sort: str | None, info: ValidationInfo) -> str | None:
        """A key the endpoint's `<Domain>SortQuery` names, or none."""
        keys = (info.context or {}).get("sort_keys", [])
        if sort is not None and sort not in keys:
            raise ValueError(f"sort must be one of {keys}")
        return sort


@dataclass(frozen=True, slots=True)
class ValueSource:
    """Where an exact filter's values come from: a lookup tool and the field of its rows.

    A `list[str]` filter matches whole, so a value the model guessed - `효소
    스테비아` for the registry's `효소처리스테비아` - finds nothing and reads as
    "none". Declared, not written into a description: the tool schema says it
    from here, and `check-backend-agent` holds every open list filter to one.
    """

    field: str
    tool: str
    value: str


class NoInput(BaseModel):
    """The filter of an endpoint that takes no query parameter (a detail, a facets read)."""

    model_config = ConfigDict(extra="forbid")


@dataclass(frozen=True, slots=True)
class Tool:
    """One tool the agent may call, declared rather than written (rule://backend-agent).

    A tool is one GET route of the agent API seen from the agent: the same
    filter model the router builds from query parameters, the same read model
    it answers with, the same sort vocabulary. Declaring it as data keeps a
    tool module to one constant and keeps the agent from a second copy of the
    read logic - an answer in chat is the query a caller can run.

    The item model is what makes bind possible: the model writes `$state` paths
    into a result before the result exists, and it can only because the shape
    is known up front. `run` is one HTTP call on the app's own ASGI
    (`AgentApi`), with the turn's bearer - parallel tool calls are parallel
    requests, each on a session of its own.
    """

    name: str
    #: What the tool is for, in a sentence - the only prose a declaration writes.
    #: Field meanings, match kinds, value sources, sort keys and a rank row's
    #: fields are generated (`description`, `input_schema`), so a rename or a
    #: new lookup is one declaration, never a sentence to find and fix.
    purpose: str
    kind: ToolKind
    #: The agent API route this tool is the view of, `GET /<prefix><path>` as
    #: the router serves it - `check-backend-agent` holds the two to each other.
    endpoint: str
    item_model: type[BaseModel]
    #: The endpoint's query parameters as one object - the router's own filter
    #: model. The path parameters (`{library_title_id}`) are read off
    #: `endpoint`, so the tool takes exactly what the route takes.
    filter_model: type[BaseModel] = NoInput
    #: Whether the route answers a page (`Page[...]`, a ranking) the tool asks
    #: for by `limit`, `sort` and `order` - or one object (a row's detail, a
    #: facets read), which the tool answers as a page of that one.
    paged: bool = True
    #: The item fields a model sees in a bound result's envelope (ids and names).
    #: A ranking's row is small and every field of it is the answer, so a rank
    #: tool declares none and shows its whole row (`shown_fields`).
    summary_fields: tuple[str, ...] = ()
    #: Measurements a summary row carries wherever the row holds one: a nutrition row
    #: is its values, and a read that names none (a name alone) is still
    #: asked for one - measured on QA, "두부에 식이섬유가 많아?" read 두부's seven
    #: rows unsorted, saw no 식이섬유, and answered "표에서 확인하세요" twice of two.
    summary_measures: tuple[str, ...] = ()
    #: `global` - the rows are the same for every user, so a memo is shared.
    scope: Literal["global", "user"] = "global"
    #: The endpoint's own `<Domain>SortQuery` alias - the keys `sort` may name.
    sort_query: Any = None
    #: The sort the list is asked for when the model names none.
    default_sort: tuple[str, str] | None = None
    #: The lookup each exact `list[str]` filter's values come from.
    sources: tuple[ValueSource, ...] = ()
    #: Facts about the data a reader of the result must be told (a coverage caveat),
    #: written for the reader: said under every answer whose screen binds the result.
    notes: tuple[str, ...] = ()

    def description(self) -> str:
        """What the model is told the tool does: purpose, kind, a rank row's shape, the notes.

        The tool describes itself whole: the kind's meaning (where the result
        goes, what the model sees of it) rides with the purpose, so the prompt
        keeps no list of tools by kind - a tool's declaration is the one place
        it is explained.
        """
        parts = [self.purpose, KIND_MEANINGS[self.kind]]
        if self.kind == "rank":
            parts.append(RANK_SENTENCE.format(fields=", ".join(self.item_fields())))
        parts.extend(self.notes)
        return " ".join(parts)

    def sort_keys(self) -> list[str]:
        """The keys the endpoint sorts by, read off its `Literal[...] | None` alias."""
        if self.sort_query is None:
            return []
        optional = get_args(self.sort_query)[0]
        return [key for member in get_args(optional) for key in get_args(member)]

    def input_schema(self, aliases: Mapping[str, str] | None = None) -> dict[str, Any]:
        """The filter's JSON Schema plus `limit`, `sort`, `order` - what the model may send.

        Each property is described from the glossary (the OpenAPI schema's own
        wording), how it matches, where its values come from and - for an
        option list of declared names (`group_by`, `sort`) - what each means.
        `aliases` names a value's source as the model reaches it, when the
        declared lookup is offered under another call (an entity's facets).
        """
        aliases = aliases or {}
        model = self._input_model()
        schema = model.model_json_schema()
        properties = schema.setdefault("properties", {})
        if self.paged:
            properties["limit"] = {
                "type": "integer",
                "minimum": 1,
                "maximum": TOOL_PAGE_MAX,
                "default": TOOL_PAGE_DEFAULT,
            }
            if keys := self.sort_keys():
                properties["sort"] = {"type": "string", "enum": keys}
                properties["order"] = {
                    "type": "string",
                    "enum": ["asc", "desc"],
                    "default": "desc",
                }
        sources = {source.field: source for source in self.sources}
        fields = model.model_fields
        for name, prop in properties.items():
            words = [describe_name(name) or name]
            end = next((suffix for suffix in RANGE_ENDS if name.endswith(suffix)), None)
            if end is not None and name.removesuffix(end) in LABELS:
                words = [f"{LABELS[name.removesuffix(end)]} {RANGE_ENDS[end]}"]
            # A value's regex is the filter model's to hold (`parse`), not the
            # provider's: a function schema is decoded under a subset of JSON
            # Schema, and measured, a `where` clause's grouped pattern ended a
            # turn with MALFORMED_FUNCTION_CALL - as an enum of 157 options did (below).
            _drop_patterns(prop)
            if name == WHERE_FIELD:
                words.append(WHERE_SENTENCE)
            elif name in fields and (match := _match_kind(fields[name].annotation)) is not None:
                words.append(match)
            if (source := sources.get(name)) is not None:
                tool = aliases.get(source.tool, source.tool)
                words.append(SOURCE_SENTENCE.format(tool=tool, value=source.value))
            # An optional Literal is `anyOf: [{enum}, {null}]` - the options are the same.
            options = prop.get("enum") or next(
                (m["enum"] for m in prop.get("anyOf", []) if "enum" in m), []
            )
            if 0 < len(options) <= LABELLED_OPTIONS_MAX and all(o in LABELS for o in options):
                words.append("·".join(f"{option}({LABELS[option]})" for option in options))
            elif len(options) > LABELLED_OPTIONS_MAX:
                # An enum past what a provider's function schema takes: measured when
                # the nutrition table held 157 measurement columns (24 now, so the
                # bound is kept, not met), gemini-3.1-flash-lite answered
                # MALFORMED_FUNCTION_CALL and the turn ended empty. The option is
                # named in words; `parse` still holds it to the same Literal.
                prop.clear()
                prop.update({"type": "string"})
                words.append(COLUMN_NAME_SENTENCE)
            prop["description"] = " - ".join(words)
        return schema

    def bound(self) -> bool:
        """Whether the result is bound into `/state` rather than handed to the model."""
        return self.kind in BOUND_KINDS

    def item_fields(self) -> list[str]:
        """The field names of one result item - the paths a model may bind to."""
        return list(self.item_model.model_fields)

    def shown_fields(self, asked: Mapping[str, Any] | None = None) -> tuple[str, ...]:
        """The fields of each item a bound result's envelope shows: a rank row whole.

        A page shows its summary and the columns the call sorted and compared
        by: measured on QA, "불닭볶음면이랑 김치사발면 중 나트륨" read both sorted by
        나트륨, saw only 에너지·단백질 in the summary, and answered "표에서 비교해
        보세요" with no number; 두부's 식이섬유 went the same way.
        """
        if self.kind == "rank":
            return tuple(self.item_fields())
        asked = asked or {}
        clauses = (WHERE.match(str(clause)) for clause in asked.get("where") or [])
        named = [asked.get("sort"), *(clause.group(1) for clause in clauses if clause)]
        items = self.item_fields()
        extra = [name for name in named if name in items and name not in self.summary_fields]
        return (*self.summary_fields, *dict.fromkeys(extra))

    def parse(self, arguments: dict[str, Any]) -> tuple[BaseModel, dict[str, Any]]:
        """The inputs (path values and filter) and the paging (`limit`, `sort`, `order`), validated.

        A `ValidationError` is the model's mistake: a filter the endpoint
        refuses, or a sort key it does not offer (`Paging` raises it for both).
        """
        paging: dict[str, Any] = {}
        if self.paged:
            asked = Paging.model_validate(
                {key: arguments[key] for key in PAGING_ARGUMENTS if key in arguments},
                context={"sort_keys": self.sort_keys()},
            )
            paging["limit"] = min(max(asked.limit, 1), TOOL_PAGE_MAX)
            if asked.sort is not None:
                paging |= {"sort": asked.sort, "order": asked.order}
            elif self.default_sort is not None:
                paging |= dict(zip(("sort", "order"), self.default_sort, strict=True))
        model = self._input_model()
        fields = model.model_fields
        inputs = model.model_validate(
            {
                # One value for a multi-select is a list of one, as `?field=a` is on the
                # wire - measured: the model sent `"효소처리스테비아"` for the list and
                # was refused, then retried, a wasted call and a failed bound ref.
                key: [value]
                if key in fields
                and get_origin(fields[key].annotation) is list
                and not isinstance(value, list)
                else value
                for key, value in arguments.items()
                if key not in PAGING_ARGUMENTS
            }
        )
        return inputs, paging

    async def run(
        self, api: AgentApi, token: str, inputs: BaseModel, paging: dict[str, Any]
    ) -> Page[Any]:
        """One page and its total - the route's own answer, read as the declared models.

        A detail or facets read is a page of the one object it answers; a
        ranking is its `RankPage` (`years` None when it says its own span).
        """
        if not self.paged:
            body = await api.get(token, self._path(inputs), self._params(inputs))
            return Page(items=[self.item_model.model_validate(body)], total=1)
        body = await api.get(
            token, self._path(inputs), {**self._params(inputs), **_page_params(paging)}
        )
        if self.kind != "rank":
            items = [self.item_model.model_validate(row) for row in body["items"]]
            return Page(items=items, total=body["total"])
        return RankPage.model_validate(body)

    async def page(
        self,
        api: AgentApi,
        token: str,
        inputs: BaseModel,
        paging: dict[str, Any],
        offset: int,
        limit: int,
    ) -> list[Any]:
        """The rows of one window of a list tool's result, in the result's order.

        The order ends on the entity's key (`engine/query.py`), so windows read
        one after another cover the whole once - what an export walks.
        """
        window = {**_page_params(paging), "offset": offset, "limit": limit}
        body = await api.get(token, self._path(inputs), {**self._params(inputs), **window})
        return [self.item_model.model_validate(row) for row in body["items"]]

    def _path(self, inputs: BaseModel) -> str:
        """The route's path with the tool's path values in it - `GET ` and the prefix apart."""
        values = {name: getattr(inputs, name) for name in self._path_params()}
        return self.endpoint.removeprefix("GET ").format(**values)

    def _params(self, inputs: BaseModel) -> dict[str, Any]:
        """The filter's fields as query parameters - the path values and the unset left out."""
        return inputs.model_dump(mode="json", exclude=set(self._path_params()), exclude_none=True)

    def _path_params(self) -> list[str]:
        """The path parameters of the endpoint, in order - `{library_title_id}` and the like."""
        return PATH_PARAM.findall(self.endpoint)

    def _input_model(self) -> type[BaseModel]:
        """What the tool is sent: the path parameters and the filter's fields, as the route."""
        return _joined_model(self.filter_model, tuple(self._path_params()))


# ============================================================
# Functions
# ============================================================


@cache
def _joined_model(filter_model: type[BaseModel], paths: tuple[str, ...]) -> type[BaseModel]:
    """The filter model with the route's path parameters beside it, built once per pair."""
    if not paths:
        return filter_model
    fields: dict[str, Any] = {name: (UUID, ...) for name in paths}
    return create_model(f"{filter_model.__name__}Input", __base__=filter_model, **fields)


def _page_params(paging: dict[str, Any]) -> dict[str, Any]:
    """The page as the route takes it: `limit`, and the sort with its order when one was asked."""
    page: dict[str, Any] = {"limit": paging["limit"]}
    if "sort" in paging:
        page |= {"sort": paging["sort"], "order": paging["order"]}
    return page


def _drop_patterns(schema: Any) -> None:
    """Remove every `pattern` from one property's schema, however deep it sits."""
    if isinstance(schema, dict):
        schema.pop("pattern", None)
        for value in schema.values():
            _drop_patterns(value)
    elif isinstance(schema, list):
        for value in schema:
            _drop_patterns(value)


def _match_kind(annotation: Any) -> str | None:
    """How a filter field matches, read off its type: a list is any-of, a string a fragment.

    A fragment is `str` or an `Annotated[str, ...]` bounded by length (a
    generated filter's); a date bound carries a pattern and is neither, as a
    flag or a closed `Literal` is not.
    """
    if get_origin(annotation) is list:
        return ANY_OF_MATCH
    for member in get_args(annotation) or (annotation,):
        inner, *metadata = get_args(member) if get_origin(member) is Annotated else (member,)
        if inner is str and not any(getattr(meta, "pattern", None) for meta in metadata):
            return FRAGMENT_MATCH
    return None

# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import inspect
import re
from collections.abc import AsyncGenerator, Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, ClassVar, Literal, Optional, cast, get_args, get_origin
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    create_model,
    field_validator,
)
from sqlalchemy import (
    Boolean,
    DateTime,
    Integer,
    Numeric,
    Select,
    Text,
    func,
    null,
    select,
    true,
)
from sqlalchemy.dialects.postgresql import ARRAY, array
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import DeclarativeBase, with_parent
from sqlalchemy.sql.compiler import SQLCompiler
from sqlalchemy.sql.elements import ColumnElement
from sqlalchemy.sql.functions import FunctionElement
from sqlalchemy.sql.visitors import InternalTraversal

from app.core.exceptions import QUERY_BINDING_MISSING_CODE, QUERY_WHERE_INVALID_CODE, QueryError
from app.core.ledger import AUDIT_COLUMNS
from app.engine.glossary import YesNo
from app.engine.relations import Edge
from app.schemas.page import Page


# ============================================================
# Constants
# ============================================================

# A query entity is one derived table the API and the chat read the same way
# (rule://backend-query). Its columns are read off the SQLAlchemy model and
# each is given a **role** by its type and name - a number is a range, a sort
# key and a measure; a text is a fragment; a `_yn` a closed pair; a `_date` two
# bounds; a `_year` a year list - and only the exceptions are written: the
# columns matched whole from a list (`exact`), the ones a ranking may group by,
# the ones hidden with a reason, and the virtual ones a repository binds to an
# expression. From the declaration the filter model, the sort and group
# literals, the rank model, the facets model, the OpenAPI description and the
# agent's tool schema are generated, and `python -m app.engine.query` prints the
# manifest `check-backend-query` holds the routes, the tools and the read
# models to.

#: `stamp` is a moment the sync wrote (`source_updated_at`): a sort key and a
#: row field, never a filter - a fragment match on a timestamp is no SQL
#: (measured: `?source_updated_at=2026` answered 500).
Role = Literal["text", "exact", "number", "date", "year", "month", "flag", "stamp"]

#: Where an exact column's values come from: the entity's own `facets` route,
#: a closed vocabulary (`values` is set), or another derived table's column
#: (`<table>.<column>` - `library_title.isbn`).
FACETS = "facets"

#: What a predicate column's values are read into before the query is compiled
#: (`Query.resolved`): a session and the values asked, the values the predicate takes.
Resolver = Callable[[AsyncSession, Sequence[str]], Awaitable[Sequence[str]]]

#: What a page of rows is given beside its columns (`Query.links`): a session and the
#: rows as `row_of` made them, the same rows carrying their links.
Links = Callable[[AsyncSession, list[Any]], Awaitable[list[Any]]]

#: What a resolved value that found nothing is read as: one value no row holds.
#: An empty list is no filter at all (the model's default), so names that
#: resolve to no code would otherwise widen the page to every row.
RESOLVED_TO_NOTHING = ("",)

#: The row's id and the audit columns every table carries; never a query column.
UNQUERIED_COLUMNS = frozenset({"id", *AUDIT_COLUMNS})

#: One compared condition as the `where` parameter spells it: `protein_g>=20`,
#: `report_year>=2023`. A column of the entity's numbers or time keys (a year,
#: a month - fixed-width digits, so they compare as they read), one of five
#: operators, a plain number. Measured on the chat: "2025년 이후" was written
#: `record_year>=2025` and refused, and the model narrowed to one year instead.
WHERE_PATTERN = r"^([a-z][a-z0-9_]*)(<=|>=|<|>|=)(-?\d+(?:\.\d+)?)$"
WHERE = re.compile(WHERE_PATTERN)
WHERE_OPERATORS = {
    "<=": lambda column, value: column <= value,
    ">=": lambda column, value: column >= value,
    "<": lambda column, value: column < value,
    ">": lambda column, value: column > value,
    "=": lambda column, value: column == value,
}

#: How many rows the Excel export reads per request of the agent API - and so the
#: largest page that API answers (`AgentLimitQuery`): a tool binds a short page,
#: and the export reads the same route a window at a time.
EXPORT_WINDOW = 5000

#: The most conditions one `where` sends - every one is a predicate on the query.
WHERE_MAX = 10

#: How many years a ranking's span is read over - a series of years is far shorter.
YEARS_MAX = 100

#: The first year a span may start at. The tables hold the source's typos as
#: they were published - a report year `0000`, seven reports dated 2103 - and a
#: span read off their keys said "0000~2103년 누적" under a ranking of one
#: classification column (measured on the chat, 2026-10-07). A span is the
#: years a reader can believe: from this one to today's.
YEAR_FLOOR = 1900

#: The calendar the publishers date their rows in. The container runs in UTC,
#: and between midnight and 09:00 KST its `date.today()` is yesterday's - the
#: day the chat called "today" was one behind the source's newest rows.
SOURCE_ZONE = ZoneInfo("Asia/Seoul")

#: How a day is written: the publishers' fixed-width `YYYYMMDD`, what every
#: `_date` column holds - a derive day and the chat's day bound alike.
DAY_FORMAT = "%Y%m%d"

#: The roles a `where` clause compares: a number, and a time key as text.
TIME_ROLES: tuple[Role, ...] = ("year", "month")
COMPARED_ROLES: tuple[Role, ...] = ("number", *TIME_ROLES)

#: How a ranking folds a measure over each group.
Aggregate = Literal["sum", "avg", "min", "max"]
AGGREGATES: dict[str, Callable[[Any], Any]] = {
    "sum": func.sum,
    "avg": func.avg,
    "min": func.min,
    "max": func.max,
}

#: The longest fragment a text filter accepts. It is the widest filterable
#: column (`user.email`, String(255)): a needle longer than the haystack can
#: never match, so a longer string is a client bug answered at the boundary
#: rather than a full scan that returns nothing.
TEXT_FILTER_MAX_LENGTH = 255

#: The function a column's character index is built over -
#: `string_to_array(<column>, NULL)`, one element per character, under GIN. A
#: word shorter than a trigram (`TRIGRAM_WIDTH`) is no fragment `gin_trgm_ops`
#: can look up, so `라면` scanned the whole table; every character of it in the
#: value is a necessary condition this index answers, and the `LIKE` beside it
#: still decides. Measured 2026-10-07 over 1,856,644 product names, a count:
#: `라면` (2,109 rows) 165 -> 4 ms, `우유` 160 -> 10 ms, `김치` (27,333) 160 ->
#: 55 ms, `면` 162 -> 12 ms; 35 MB. Asked for a word with no ASCII in it only:
#: a digit is in a name too often for its characters to narrow anything - `00`
#: (34,956 rows) took 244 ms for a page and its count against 157 without, the
#: planner trusting an index that returned most of the table.
LETTERS_FUNCTION = "string_to_array"
TRIGRAM_WIDTH = 3

#: The most values one multi-select filter sends. The screen disables the rest
#: of the options at this count. Each value is one `&name=value` on the request
#: line, and a classification name is 16 characters at the median (≈160 bytes percent-encoded,
#: 2026-09-26), so twenty stay well inside a proxy's 8 KB request line; an
#: uncapped list is a request line that a proxy, not the router, refuses.
FILTER_VALUES_MAX = 20

#: A facet searched by a fragment answers its best 50; a select shows a page, not the vocabulary.
FACET_MATCH_LIMIT = 50

#: What a folded text match reads past, on both sides: the space and the middle
#: dots the 공전 and the registries type and retype (`시안화 수소` / `시안화수소`,
#: `속대·포엽` / `속대‧포엽`). Measured 2026-10-18: 341 of 5,687 classification names and
#: 893,417 of 1,856,644 item names hold a space; the dots are rarer (15 / 662).
#: Nothing else is folded - a dot, a hyphen, a bracket or a Greek letter in a
#: name tells it from another (`2-1` / `21`, `B. breve`), and a fragment match
#: already finds `breve` or `BBR` without them.
FOLDED_CHARACTERS = " ·‧․"

#: One end of a date range: the publisher's fixed-width day (`20260914`) or its
#: dashed spelling, which the filter takes as the same day; any other shape
#: would compare as text against nothing it means, so it is a 422.
DATE_BOUND = r"^\d{4}-?\d{2}-?\d{2}$"
YEAR_VALUE = r"^\d{4}$"
YEAR_WIDTH = 4

#: `YYYYMM` - the month a day falls in, the fixed-width prefix of a `_date`.
MONTH_WIDTH = 6
MONTH_VALUE = r"^\d{6}$"
#: Each time spelling: its pattern and an example. Measured on the chat:
#: `record_month>=01` read 0 rows and `record_month>=1` every month there is,
#: both silently - a month is `202501`, compared as text of its width.
TIME_SHAPES: dict[str, tuple[str, str]] = {
    "YYYY": (YEAR_VALUE, "2025"),
    "YYYYMM": (MONTH_VALUE, "202501"),
    "YYYYMMDD": (DATE_BOUND, "20250101"),
}
TIME_SHAPE_OF: dict[Role, str] = {"year": "YYYY", "month": "YYYYMM"}

Fragment = Annotated[str, StringConstraints(min_length=1, max_length=TEXT_FILTER_MAX_LENGTH)]
ExactFilterValue = Annotated[
    str, StringConstraints(min_length=1, max_length=TEXT_FILTER_MAX_LENGTH)
]
DateBound = Annotated[str, StringConstraints(pattern=DATE_BOUND)]
YearValue = Annotated[str, StringConstraints(pattern=YEAR_VALUE)]
MonthValue = Annotated[str, StringConstraints(pattern=MONTH_VALUE)]
WhereClause = Annotated[str, StringConstraints(pattern=WHERE_PATTERN)]


# ============================================================
# Classes
# ============================================================


class QueryFilter(BaseModel):
    """The base of every generated filter: `where` is held to the entity's compared columns.

    The compared columns - its numbers and its time keys - are a class
    variable the generator sets, so the validator is one decorated method
    every generated model shares - what Pydantic reads as a validator, and
    what the exception rule exempts.
    """

    model_config = ConfigDict(extra="forbid")

    compared_columns: ClassVar[frozenset[str]] = frozenset()
    #: Each time key's spelling: a year `YYYY`, a month `YYYYMM` - text of a fixed
    #: width, so a bound of another width compares as text against nothing it means.
    time_shapes: ClassVar[dict[str, str]] = {}

    @field_validator("where", check_fields=False)
    @classmethod
    def _known_compared(cls, where: list[str]) -> list[str]:
        for clause in where:
            matched = WHERE.match(clause)
            if matched is None or matched.group(1) not in cls.compared_columns:
                raise ValueError(f"where names no number or year/month column: {clause}")
            shape = cls.time_shapes.get(matched.group(1))
            if shape is not None and not re.match(TIME_SHAPES[shape][0], matched.group(3)):
                raise ValueError(
                    f"{matched.group(1)} is a {shape} key, e.g. {TIME_SHAPES[shape][1]}: {clause}"
                )
        return where


@dataclass(frozen=True, slots=True)
class Column:
    """One queryable column: its name, its role, and for an exact one where its values come from."""

    name: str
    role: Role
    #: `FACETS`, `<entity>.<field>`, or None for a closed vocabulary / any other role.
    source: str | None = None
    #: A closed vocabulary the schema fixes (`Y`/`N`, the report kinds).
    values: tuple[str, ...] | None = None
    #: Not a column of the table: the repository binds it to an expression or a predicate.
    virtual: bool = False
    #: A flag's value when the caller sends none (`mapped` is on unless turned off).
    default: bool | None = None
    #: A list hanging off the row (an ingredient line, an allergen, a claim): several values
    #: are the rows holding every one, each value its own predicate.
    all_of: bool = False


@dataclass(frozen=True, slots=True)
class Entity:
    """The query contract of one derived table - declared by exception over its model."""

    name: str
    model: type[DeclarativeBase]
    #: Columns matched whole from a list, and where their values come from.
    exact: Mapping[str, str | tuple[str, ...]] = field(default_factory=dict)
    #: Columns a ranking may group by (an exact, a year or a text key such as a licence).
    groups: tuple[str, ...] = ()
    #: Columns not offered, each with its reason.
    hidden: Mapping[str, str] = field(default_factory=dict)
    #: Columns that are not on the table: a year read off a date, a join the repository walks.
    virtual: tuple[Column, ...] = ()
    #: The tiebreak the pages are keyed by - a stable order under any sort.
    key: tuple[str, ...] = ()
    #: The order a list has when the caller names no sort.
    default_order: tuple[tuple[str, str], ...] = ()
    #: Closed vocabularies the facets route answers too - which of the fixed
    #: values the rows hold, so a select offers only what can match.
    offered: tuple[str, ...] = ()
    #: Text columns matched with `FOLDED_CHARACTERS` read out of both sides. Declared
    #: only on a small table: the fold is a `replace()` over the column, which no
    #: index the table has can answer - measured 2026-10-18 on 1,856,644 product
    #: names, `신라면` went from 3 ms (trigram) to 284 ms folded. A table that size
    #: folds through a stored column with its own index, not here.
    folded: tuple[str, ...] = ()

    def columns(self) -> tuple[Column, ...]:
        """Every query column with its role: the model's, roles inferred, then the virtual ones."""
        found: list[Column] = []
        for mapped in cast(Any, self.model).__table__.columns:
            name = mapped.name
            if name in UNQUERIED_COLUMNS or name in self.hidden:
                continue
            if name in self.exact:
                found.append(_exact(name, self.exact[name]))
            else:
                found.append(_inferred(name, mapped.type))
        return (*found, *self.virtual)

    def column(self, name: str) -> Column:
        return next(column for column in self.columns() if column.name == name)

    def names(self, *roles: Role) -> tuple[str, ...]:
        return tuple(column.name for column in self.columns() if column.role in roles)

    def filter_model(self, class_name: str) -> type[BaseModel]:
        """The query parameters as one object: every column by its role, plus `where`."""
        fields: dict[str, Any] = {}
        for column in self.columns():
            fields.update(_filter_fields(column))
        compared = self.names(*COMPARED_ROLES)
        if compared:
            fields["where"] = (
                list[WhereClause],
                Field(default_factory=list, max_length=WHERE_MAX),
            )
        model = create_model(class_name, __base__=QueryFilter, **fields)
        model.compared_columns = frozenset(compared)
        model.time_shapes = {
            column.name: TIME_SHAPE_OF[column.role]
            for column in self.columns()
            if column.role in TIME_SHAPE_OF
        }
        return model

    def sort_literal(self) -> Any:
        """Every column but a flag, sortable - a `Literal` the router closes `sort` on."""
        sortable = tuple(c.name for c in self.columns() if c.role != "flag")
        return Literal[sortable]

    def rank_model(self, class_name: str, filter_model: type[BaseModel]) -> type[BaseModel]:
        """A narrowing plus what it is grouped by and what is folded over each group."""
        fields: dict[str, Any] = {"group_by": (self._group_literal(), ...)}
        if self.names("number"):
            fields["measure"] = (self._measure_literal() | None, None)
            fields["aggregate"] = (Aggregate, "sum")
        return create_model(class_name, __base__=filter_model, **fields)

    def facets_model(self, class_name: str) -> type[BaseModel]:
        """One list of values per exact column the entity's own rows answer for."""
        fields: dict[str, Any] = {name: (list[str], ...) for name in self._facet_names()}
        return create_model(class_name, __config__=ConfigDict(extra="forbid"), **fields)

    def manifest(self) -> dict[str, Any]:
        """What the harness reads: the columns with their roles, and what is generated from them."""
        return {
            "name": self.name,
            "table": cast(Any, self.model).__tablename__,
            "columns": [
                {
                    "name": c.name,
                    "role": c.role,
                    "source": c.source,
                    "values": list(c.values) if c.values else None,
                    "virtual": c.virtual,
                }
                for c in self.columns()
            ],
            "hidden": dict(self.hidden),
            "groups": list(self.groups),
            "facets": list(self._facet_names()),
            "key": list(self.key),
        }

    def _facet_names(self) -> tuple[str, ...]:
        """The columns the entity's own facets route answers for: facet exacts and years."""
        return tuple(
            c.name
            for c in self.columns()
            if (c.role == "exact" and c.source == FACETS)
            or c.role == "year"
            or c.name in self.offered
        )

    def _group_literal(self) -> Any:
        return Literal[self.groups]

    def _measure_literal(self) -> Any:
        return Literal[self.names("number")]


class RankRow(BaseModel):
    """One group of a ranking: what it is, how it reads, how many rows, and the folded measure."""

    model_config = ConfigDict(extra="forbid")

    key: str | None
    label: str | None
    row_count: int
    value: float | None = None


class RankPage(Page[RankRow]):
    """A page of a ranking, how many rows the whole ranking folded, and the years it spanned.

    `total` is the page's collection - the groups; `row_total` is the rows the
    narrowing holds across every group, the whole a share is taken of.
    Measured: "전체 검사 기록 중 부적합 비율" bound its whole to a rank's
    `total` and read 4 - the count of verdicts, not of records.

    `years` is the first and last year a ranking folded when it says no period
    of its own (`spread_year`), None when it does (a series by year, a year
    condition). Measured on conversation fc972aed: "제일 많이 생산하는 제품"
    summed 2016-2025 and the answer said "308만 kg" as a reader takes one
    year's; nothing in the result said it spanned ten.
    """

    row_total: int
    years: list[str] | None = None


@dataclass(frozen=True, slots=True)
class EntityReads:
    """How one query entity is read through its service: four reads and the row on the wire.

    The agent API (`routers/agent_<domain>.py`) serves every entity through this one
    shape, so a route is a line calling a read by its slot. The methods are
    referenced, not named: a misspelling fails at import, and the reachability
    gate sees the call. Filled per entity in `dependencies/entity.py`.
    """

    entity: Entity
    #: `(offset, limit, filters, sort, order)` - one page of rows.
    list: Callable[..., Awaitable[Sequence[Any]]]
    #: `(filters)` - the rows the narrowing holds.
    count: Callable[..., Awaitable[int]]
    #: `(offset, limit, filters, sort, order)` - one page of a ranking's groups.
    list_groups: Callable[..., Awaitable[list[RankRow]]]
    #: `(filters)` - the groups the ranking holds.
    count_groups: Callable[..., Awaitable[int]]
    #: One row as the list answers it.
    row_model: type[BaseModel]


class HoldsLetters(ColumnElement[bool]):
    """The value holds every character of a word - what a character index answers.

    PostgreSQL's alone (`string_to_array(...) @> ARRAY[...]`); any other
    dialect reads it as true, which is what it is beside the `LIKE` it narrows
    for: the rows are the `LIKE`'s either way, only found sooner.
    """

    inherit_cache = True
    _traverse_internals = [  # noqa: RUF012 - SQLAlchemy's own class attribute
        ("column", InternalTraversal.dp_clauseelement),
        ("letters", InternalTraversal.dp_string_list),
    ]
    type = Boolean()

    def __init__(self, column: Any, word: str) -> None:
        self.column = column
        self.letters = list(dict.fromkeys(word))


class Query:
    """An entity compiled over its repository's bindings - the one reader of the contract.

    `bindings` maps every column name to a SQLAlchemy expression, and every
    virtual exact column to a predicate over its values. Built in the
    repository, which owns the table's SQL (rule://backend-repository-files),
    and used by every read of it: the page, the count, the ranking, the facets.
    """

    def __init__(
        self,
        entity: Entity,
        base: Callable[[], Select[Any]],
        bindings: Mapping[str, Any] | None = None,
        predicates: Mapping[str, Callable[[Sequence[str]], Any]] | None = None,
        labels: Mapping[str, Any] | None = None,
        row_of: Callable[[Any], Any] = lambda row: row[0],
        resolvers: Mapping[str, Resolver] | None = None,
        links: Links | None = None,
    ) -> None:
        self.entity = entity
        self.base = base
        #: What one selected row becomes: the model (`select(Model)`) or a mapping of columns.
        self.row_of = row_of
        #: What a page of rows carries beside its columns - where each row leads in
        #: another table (`engine.codex_link`: the 공전 section a clause is written in),
        #: read once per page for every read that answers rows: the page, an edge's
        #: page and one row. Not the export's stream: its cursor is open while it
        #: yields, and a file has no link to follow.
        self.links = links
        self.predicates = dict(predicates or {})
        #: Per predicate column, what its values are read into before the
        #: predicate sees them (`resolved`).
        self.resolvers = dict(resolvers or {})
        self.labels = dict(labels or {})
        # Every column of the table, the hidden ones too: a hidden column is not
        # offered, but the key a page is stable on may be one (a row's digest).
        self.bindings: dict[str, Any] = {
            mapped.name: getattr(entity.model, mapped.name)
            for mapped in cast(Any, entity.model).__table__.columns
        }
        self.bindings.update(bindings or {})
        #: The text columns a character index serves (`LETTERS_FUNCTION`), read off
        #: the table's own indexes so the declaration and the index cannot part.
        self.lettered = _lettered(cast(Any, entity.model).__table__)
        unbound = [
            c.name
            for c in entity.columns()
            if c.name not in self.bindings and c.name not in self.predicates
        ]
        if unbound:
            raise QueryError(
                f"{entity.name}: columns with no binding: {unbound}", QUERY_BINDING_MISSING_CODE
            )

    def narrowed(self, query: Select[Any], filters: BaseModel | None) -> Select[Any]:
        """The query with every filter the caller named, compiled by the column's role."""
        if filters is None:
            filters = self.entity.filter_model("Defaults")()
        for column in self.entity.columns():
            for predicate in self._predicates(column, filters):
                query = query.where(predicate)
        for clause in getattr(filters, "where", []):
            matched = WHERE.match(clause)
            assert matched is not None  # noqa: S101 - the model's validator refused others
            name, operator, number = matched.groups()
            # A time key is text of fixed width: `202504` compares as it reads.
            compared = number if self.entity.column(name).role in TIME_ROLES else Decimal(number)
            query = query.where(WHERE_OPERATORS[operator](self.bindings[name], compared))
        return query

    async def resolved[F: BaseModel | None](self, session: AsyncSession, filters: F) -> F:
        """The filters with each resolved column's values read into what its predicate takes.

        A registry name is matched through the registry's codes, and asked as the
        names the planner cannot know how many rows stand behind one: it
        estimated 262 for its most common name and met 452,089, hashed them all and sorted
        them for a page of 25 (3.8 s, measured 2026-10-07). Read into the codes
        first, the codes are literals it has statistics for.

        An `all_of` column's resolved value is one list per asked value - a
        `list[list[str]]` in a `list[str]` field, which `model_copy` does not
        validate; nothing reads the copy but `_predicates`.
        """
        if filters is None or not self.resolvers:
            return filters
        update: dict[str, Any] = {}
        for name, resolve in self.resolvers.items():
            if not (value := getattr(filters, name, None)):
                continue
            if self.entity.column(name).all_of:
                update[name] = [
                    list(await resolve(session, [one])) or list(RESOLVED_TO_NOTHING)
                    for one in value
                ]
            else:
                update[name] = list(await resolve(session, value)) or list(RESOLVED_TO_NOTHING)
        return cast(F, filters.model_copy(update=update)) if update else filters

    def ordered(
        self,
        query: Select[Any],
        sort: str | None,
        order: str,
        filters: BaseModel | None = None,
    ) -> Select[Any]:
        """The caller's sort, then the entity's default order, then its key - a stable page.

        With no sort, a row whose text is a fragment filter whole comes first:
        `밀가루` before `메밀가루`, which the code order put ahead of it.
        """
        ordering: list[Any] = []
        if sort is not None:
            column = self.bindings[sort]
            ordering.append(column.desc().nulls_last() if order == "desc" else column.asc())
        else:
            ordering.extend(self._whole_first(filters))
            for name, direction in self.entity.default_order:
                column = self.bindings[name]
                ordering.append(column.desc().nulls_last() if direction == "desc" else column.asc())
        ordering.extend(self.bindings[name] for name in self.entity.key)
        return query.order_by(*ordering)

    async def list(
        self,
        session: AsyncSession,
        filters: BaseModel | None,
        offset: int,
        limit: int,
        sort: str | None = None,
        order: str = "asc",
    ) -> Sequence[Any]:
        filters = await self.resolved(session, filters)
        query = self.ordered(self.narrowed(self.base(), filters), sort, order, filters)
        rows = await session.execute(query.offset(offset).limit(limit))
        return await self._linked(session, [self.row_of(row) for row in rows.all()])

    async def get(self, session: AsyncSession, row_id: UUID) -> Any:
        """The row the id names as the list answers it - joined columns included - or None."""
        rows = await session.execute(self.base().where(self.bindings["id"] == row_id))
        found = rows.first()
        return None if found is None else (await self._linked(session, [self.row_of(found)]))[0]

    async def count(self, session: AsyncSession, filters: BaseModel | None) -> int:
        narrowed = self.narrowed(self.base(), await self.resolved(session, filters))
        total = await session.execute(select(func.count()).select_from(narrowed.subquery()))
        return total.scalar_one()

    async def list_related(
        self,
        session: AsyncSession,
        parent: Any,
        edge: Edge,
        filters: BaseModel | None,
        offset: int,
        limit: int,
        sort: str | None = None,
        order: str = "asc",
    ) -> Sequence[Any]:
        """The rows of this entity at the far end of `edge` from `parent`, narrowed and ordered.

        `with_parent` compiles the edge's own `primaryjoin` off the parent's
        values - a self edge and a viewonly edge alike - so no query names the
        two tables' columns a second time (rule://backend-relations).
        """
        filters = await self.resolved(session, filters)
        narrowed = self.narrowed(self._from(parent, edge), filters)
        rows = await session.execute(
            self.ordered(narrowed, sort, order, filters).offset(offset).limit(limit)
        )
        return await self._linked(session, [self.row_of(row) for row in rows.all()])

    async def count_related(
        self, session: AsyncSession, parent: Any, edge: Edge, filters: BaseModel | None
    ) -> int:
        narrowed = self.narrowed(self._from(parent, edge), await self.resolved(session, filters))
        total = await session.execute(select(func.count()).select_from(narrowed.subquery()))
        return total.scalar_one()

    def stream(
        self,
        session: AsyncSession,
        filters: BaseModel | None,
        sort: str | None,
        order: str,
        limit: int,
        size: int,
    ) -> AsyncGenerator[list[Any]]:
        """Up to `limit` rows in the page's order, `size` at a time off one server-side cursor.

        One query, one sort: measured on 2025's 1,339,848 생산실적, windows of
        5,000 by OFFSET each sorted the whole again - one took 1 s at the start
        and 3 s at row 440,000, and the file was twenty minutes off.
        """
        return self._streamed(
            session,
            filters,
            lambda f: self.ordered(self.narrowed(self.base(), f), sort, order, f).limit(limit),
            size,
        )

    def stream_related(
        self,
        session: AsyncSession,
        parent: Any,
        edge: Edge,
        filters: BaseModel | None,
        sort: str | None,
        order: str,
        limit: int,
        size: int,
    ) -> AsyncGenerator[list[Any]]:
        """`stream` over the rows `edge` reaches from `parent`."""

        def query(resolved: BaseModel | None) -> Select[Any]:
            narrowed = self.narrowed(self._from(parent, edge), resolved)
            return self.ordered(narrowed, sort, order, resolved).limit(limit)

        return self._streamed(session, filters, query, size)

    def grouped(self, filters: BaseModel) -> Select[Any]:
        """(key, label, row_count, value) per group - the ranking before its page."""
        group_by = filters.group_by  # type: ignore[attr-defined] - the rank model is built at runtime (`rank_model`)
        key = self.bindings[group_by]
        label = self.labels.get(group_by, func.max(key))
        measure = getattr(filters, "measure", None)
        value = (
            AGGREGATES[getattr(filters, "aggregate", "sum")](self.bindings[measure])
            if measure is not None
            else func.count()
        )
        query = self.narrowed(self.base(), filters).with_only_columns(
            key.label("key"),
            label.label("label"),
            func.count().label("row_count"),
            value.label("value"),
        )
        return query.group_by(key)

    async def rank(
        self,
        session: AsyncSession,
        filters: BaseModel,
        offset: int,
        limit: int,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[RankRow]:
        """One page of the ranking: a year or month series oldest first, anything else largest.

        `sort` is `key`, `row_count` or `value`; the default is the value the
        ranking folds (the count when no measure was named).
        """
        query = self.ranked(await self.resolved(session, filters), sort, order)
        rows = await session.execute(query.offset(offset).limit(limit))
        return [_rank_row(row) for row in rows]

    def ranked(self, filters: BaseModel, sort: str | None, order: str) -> Select[Any]:
        """The ranking's groups in the ranking's order, every one of them."""
        query = self.grouped(filters)
        group_by = filters.group_by  # type: ignore[attr-defined] - the rank model is built at runtime (`rank_model`)
        is_time = self.entity.column(group_by).role in ("year", "month")
        columns = {"key": query.selected_columns.key, "row_count": query.selected_columns.row_count}
        columns["value"] = query.selected_columns.value
        # NULL keys last whichever way: a group of rows with no value is one
        # group, and SQLite and Postgres disagree on where a bare ASC puts it.
        key_last = columns["key"].asc().nulls_last()
        if sort is None:
            ordering = [key_last] if is_time else [columns["value"].desc().nulls_last(), key_last]
        else:
            chosen = columns[sort]
            directed = chosen.desc().nulls_last() if order == "desc" else chosen.asc().nulls_last()
            ordering = [directed, key_last]
        return query.order_by(*ordering)

    async def stream_groups(
        self,
        session: AsyncSession,
        filters: BaseModel,
        sort: str | None,
        order: str,
        limit: int,
        size: int,
    ) -> AsyncGenerator[list[RankRow]]:
        """`stream` of a ranking: the grouping folded once, its groups read off one cursor.

        Measured: a window of 5,000 groups of 2025's 생산실적 by product folded
        all 1.3 million rows again - six seconds a window.
        """
        groups = self._streamed(
            session, filters, lambda f: self.ranked(f, sort, order).limit(limit), size, plain=True
        )
        async for rows in groups:
            yield [_rank_row(row) for row in rows]

    async def count_groups(self, session: AsyncSession, filters: BaseModel) -> int:
        grouped = self.grouped(await self.resolved(session, filters))
        total = await session.execute(select(func.count()).select_from(grouped.subquery()))
        return total.scalar_one()

    async def facets(
        self,
        session: AsyncSession,
        contains: str | None = None,
        names: Sequence[str] | None = None,
    ) -> dict[str, list[str]]:
        """Every value each facet column holds, sorted, NULL left out - a select's options.

        With `contains`, each list is the values holding that fragment, best
        first, at most `FACET_MATCH_LIMIT`. With `names`, only those facets are
        read; the others answer empty.
        """
        answer: dict[str, list[str]] = {}
        for name in self.entity._facet_names():
            if names is not None and name not in names:
                answer[name] = []
                continue
            column = self.bindings[name]
            if contains is None:
                # A year list reads newest first, the way a year select is picked from.
                ordering = (
                    column.desc() if self.entity.column(name).role == "year" else column.asc()
                )
                query = (
                    self.base()
                    .with_only_columns(column)
                    .where(column.is_not(None))
                    .distinct()
                    .order_by(ordering)
                )
            else:
                query = (
                    self.base()
                    .with_only_columns(column)
                    .where(column.is_not(None), column.ilike(f"%{contains}%"))
                    # GROUP BY, not DISTINCT: PostgreSQL refuses a DISTINCT
                    # ordered by expressions the select list does not hold.
                    .group_by(column)
                    .order_by(*_fragment_ranking(column, contains))
                    .limit(FACET_MATCH_LIMIT)
                )
            rows = await session.execute(query)
            answer[name] = [str(value) for (value,) in rows.all() if value]
        return answer

    def _whole_first(self, filters: BaseModel | None) -> list[Any]:
        """Per fragment filter on a bound text column, its rows holding the fragment whole first."""
        ordering: list[Any] = []
        for column in self.entity.columns():
            value = getattr(filters, column.name, None)
            if column.role == "text" and value and column.name not in self.predicates:
                folded = column.name in self.entity.folded
                bound = self.bindings[column.name]
                if folded:
                    bound = _fold_sql(bound)
                ordering.append((bound == (_fold(str(value)) if folded else value)).desc())
        return ordering

    def _predicates(self, column: Column, filters: BaseModel) -> list[Any]:
        """The predicates one column's filter fields ask for, by the column's role."""
        value = getattr(filters, column.name, None)
        if column.role == "text":
            # Each word of a fragment must be in the value, in any order: the
            # portal writes `(주)농심 구미공장` where a reader types `농심 구미공장`,
            # and one fragment of the whole matched nothing (measured on the chat).
            words = [] if value is None else str(value).split()
            # A text column with a predicate is the predicate over its words:
            # `without_ingredient_name` is a NOT EXISTS per word.
            predicate = self.predicates.get(column.name)
            if predicate:
                return [predicate(words)] if words else []
            if column.name in self.entity.folded:
                bound = _fold_sql(self.bindings[column.name])
                return [_holds(bound, _fold(word)) for word in words if _fold(word)]
            lettered = column.name in self.lettered
            return [_holds(self.bindings[column.name], word, lettered) for word in words]
        if column.role in ("exact", "year", "month"):
            if not value:
                return []
            predicate = self.predicates.get(column.name)
            if column.all_of:
                # One predicate per asked value: the row holds every one. A
                # resolved column arrives as one group per value already.
                groups = value if column.name in self.resolvers else [[one] for one in value]
                return [
                    predicate(group) if predicate else self.bindings[column.name].in_(group)
                    for group in groups
                ]
            return [predicate(value) if predicate else self.bindings[column.name].in_(value)]
        if column.role == "date":
            bound = self.bindings[column.name]
            lower = getattr(filters, f"{column.name}_from", None)
            upper = getattr(filters, f"{column.name}_to", None)
            found = [] if lower is None else [bound >= lower.replace("-", "")]
            return found if upper is None else [*found, bound <= upper.replace("-", "")]
        return [self.predicates[column.name]([])] if value else []

    async def _linked(self, session: AsyncSession, rows: list[Any]) -> list[Any]:
        """The rows with their links, when the entity declares any."""
        return rows if self.links is None or not rows else await self.links(session, rows)

    def _from(self, parent: Any, edge: Edge) -> Select[Any]:
        """The base select held to the rows `edge` reaches from `parent`."""
        return self.base().where(with_parent(parent, getattr(edge.source, edge.name)))

    async def _streamed(
        self,
        session: AsyncSession,
        filters: Any,
        query: Callable[[Any], Select[Any]],
        size: int,
        plain: bool = False,
    ) -> AsyncGenerator[list[Any]]:
        """The query's rows `size` at a time - as `row_of` reads them, or as selected (`plain`).

        `query` builds the select from the filters once they are resolved.
        """
        built = query(await self.resolved(session, filters))
        result = await session.stream(built.execution_options(yield_per=size))
        async for rows in result.partitions(size):
            yield list(rows) if plain else [self.row_of(row) for row in rows]


# ============================================================
# Functions
# ============================================================


def _rank_row(row: Any) -> RankRow:
    """One selected group as a ranking answers it: key and label as text, value a float."""
    return RankRow(
        key=None if row.key is None else str(row.key),
        label=None if row.label is None else str(row.label),
        row_count=int(row.row_count),
        value=None if row.value is None else float(row.value),
    )


def as_dependency(model: type[BaseModel]) -> Callable[..., Any]:
    """The filter model as a FastAPI dependency: one query parameter per field.

    FastAPI reads a Pydantic model given as `Annotated[Model, Query()]` only
    when it is the handler's sole query input - measured: beside `offset`,
    `limit` and `sort` it became one scalar parameter named `filters` and
    every read answered 422. So the dependency is a function whose signature
    is the model's fields, each a query parameter carrying the field's own
    constraints, and the model is built from what arrived.
    """
    from fastapi import Query as QueryParam  # noqa: PLC0415 - the one FastAPI import of core

    parameters = []
    for name, info in model.model_fields.items():
        annotation: Any = info.annotation
        is_list = get_origin(annotation) is list
        options: dict[str, Any] = {}
        for meta in info.metadata:
            if getattr(meta, "max_length", None) is not None and is_list:
                options["max_length"] = meta.max_length
        default = None if is_list or info.default is None else info.default
        parameters.append(
            inspect.Parameter(
                name,
                inspect.Parameter.KEYWORD_ONLY,
                default=QueryParam(default, **options),
                annotation=Optional[annotation] if is_list else annotation,  # noqa: UP045
            )
        )

    def build(**arguments: Any) -> BaseModel:
        try:
            return model.model_validate(
                {name: value for name, value in arguments.items() if value is not None}
            )
        except ValidationError as exc:
            # A `where` naming no number column is the caller's mistake, answered
            # as every other bad input is: 422, with the clause named.
            raise QueryError(
                "; ".join(str(error["msg"]) for error in exc.errors()), QUERY_WHERE_INVALID_CODE
            ) from exc

    build.__signature__ = inspect.Signature(parameters)
    return build


def rank_sort_literal() -> Any:
    """What a ranking sorts by - the same three for every entity."""
    return Literal["key", "row_count", "value"]


def _fragment_ranking(column: Any, contains: str, usage: Any = None) -> tuple[Any, ...]:
    """How values holding a fragment are ordered: exact, then prefix, then shortest, then text.

    With `usage` (a number per value), the most used comes before the shortest
    inside each tier: `밀` found 밀가루 ninth, behind 밀감 and its 141
    products, where 94,773 products list 밀가루 (measured 2026-10-07).
    """
    used = () if usage is None else (usage.desc(),)
    return (
        (column == contains).desc(),
        column.ilike(f"{contains}%").desc(),
        *used,
        func.length(column),
        column,
    )


def _fold(text: str) -> str:
    """A text with `FOLDED_CHARACTERS` out, as a folded column is compared."""
    return "".join(char for char in text if char not in FOLDED_CHARACTERS)


def _fold_sql(column: Any) -> Any:
    """A column with `FOLDED_CHARACTERS` out - nested `replace`, which every dialect has."""
    folded = column
    for char in FOLDED_CHARACTERS:
        folded = func.replace(folded, char, "")
    return folded


def _holds(column: Any, word: str, lettered: bool = False) -> Any:
    """The value holds the word: `LIKE` when the word has no case to fold, else `ILIKE`.

    The two answer the same rows for a caseless word (라면), and `ILIKE` folds
    every row's case to find it: 285 ms with `ILIKE`, 148 ms with `LIKE` over
    1,856,644 product names (2026-10-07). A word too short for a trigram and
    with no ASCII in it (`라면`, never `00` or a `%`) is also asked as its
    characters on a `lettered` column, which its character index answers
    (`LETTERS_FUNCTION`).
    """
    pattern = f"%{word}%"
    if word.lower() != word.upper():
        return column.ilike(pattern)
    if lettered and len(word) < TRIGRAM_WIDTH and not any(ch.isascii() for ch in word):
        return HoldsLetters(column, word) & column.like(pattern)
    return column.like(pattern)


def _lettered(table: Any) -> frozenset[str]:
    """The columns of `table` a character index is built over."""
    return frozenset(
        expression.clauses.clauses[0].name
        for index in table.indexes
        for expression in index.expressions
        if isinstance(expression, FunctionElement) and expression.name == LETTERS_FUNCTION
    )


@compiles(HoldsLetters)
def _holds_letters(_element: HoldsLetters, compiler: SQLCompiler, **kw: Any) -> str:
    return compiler.process(true(), **kw)


@compiles(HoldsLetters, "postgresql")
def _holds_letters_in_postgresql(element: HoldsLetters, compiler: SQLCompiler, **kw: Any) -> str:
    # Cast, because asyncpg binds each letter as `varchar` and `text[] @> varchar[]`
    # is no operator PostgreSQL has.
    letters = array(element.letters).cast(ARRAY(Text))
    contains = func.string_to_array(element.column, null(), type_=ARRAY(Text)).contains(letters)
    return compiler.process(contains, **kw)


def today_kst() -> date:
    """Today as the publishers date their rows - Seoul's day, whatever zone the process runs in."""
    return datetime.now(SOURCE_ZONE).date()


def believable_span(keys: Sequence[str | None], today: date) -> list[str] | None:
    """The first and last of the year keys a reader can believe, or None when none is.

    A key outside `YEAR_FLOOR`..today's year is the source's typo (`0000`,
    `2103`), not the edge of the period a ranking folded.
    """
    years = [key for key in keys if key is not None and _believable_year(key, today)]
    return [years[0], years[-1]] if years else None


def _believable_year(key: str, today: date) -> bool:
    return key.isdigit() and YEAR_FLOOR <= int(key) <= today.year


def spread_year(filters: BaseModel) -> str | None:
    """The year column a ranking folds over unsaid, or None when the ranking says its own.

    A ranking grouped by anything but its year, with no year condition, folds
    every year its rows hold - a total it states runs over a span the reader
    must be told (`RankPage.years`). A series by year, or a narrowing to
    years, says its own span.
    """
    fields = type(filters).model_fields
    group_by = getattr(filters, "group_by", None)
    options = get_args(fields["group_by"].annotation) if "group_by" in fields else ()
    year = next(
        (name for name in options if name in fields and _is_years(fields[name].annotation)),
        None,
    )
    if year is None or group_by == year:
        return None
    narrowed = getattr(filters, year) or any(
        clause.startswith(year) for clause in getattr(filters, "where", [])
    )
    return None if narrowed else year


def _inferred(name: str, column_type: Any) -> Column:
    """A column's role from its type and its name's suffix (rule://backend-field-naming).

    A number is a range, a sort key and a measure; a `_yn` the closed pair;
    a `_date` two bounds; a `_year` a list of years; any other string a
    fragment. What the naming standard promises of a name, the query keeps.
    """
    if isinstance(column_type, (Numeric, Integer)):
        return Column(name, "number")
    if isinstance(column_type, DateTime):
        return Column(name, "stamp")
    if name.endswith("_yn"):
        return Column(name, "exact", values=get_args(YesNo))
    if name.endswith("_date"):
        return Column(name, "date")
    if name.endswith("_year"):
        return Column(name, "year")
    return Column(name, "text")


def _is_years(annotation: Any) -> bool:
    """Whether a filter field is a list of years - the role `_inferred` gives a `_year`."""
    return get_origin(annotation) is list and get_args(annotation) == (YearValue,)


def _exact(name: str, source: str | tuple[str, ...]) -> Column:
    if isinstance(source, tuple):
        return Column(name, "exact", values=source)
    return Column(name, "exact", source=source)


def _many() -> Any:
    """A multi-select's field: empty by default, bounded to `FILTER_VALUES_MAX` values."""
    return Field(default_factory=list, max_length=FILTER_VALUES_MAX)


def _filter_fields(column: Column) -> dict[str, Any]:
    """The filter model's fields for one column, by its role."""
    if column.role == "text":
        return {column.name: (Optional[Fragment], None)}  # noqa: UP045 - Annotated has no `|`
    if column.role == "exact":
        element: Any = Literal[column.values] if column.values else ExactFilterValue
        return {column.name: (list[element], _many())}
    if column.role == "year":
        return {column.name: (list[YearValue], _many())}
    if column.role == "month":
        return {column.name: (list[MonthValue], _many())}
    if column.role == "date":
        return {
            f"{column.name}_from": (Optional[DateBound], None),  # noqa: UP045
            f"{column.name}_to": (Optional[DateBound], None),  # noqa: UP045
        }
    if column.role == "flag":
        return {column.name: (bool, column.default if column.default is not None else False)}
    return {}

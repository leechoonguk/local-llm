"""The query engine: roles read off a model, the models generated from them, and the SQL compiled.

Exercised on a sample schema of the tests' own (`tests/engine/sample.py`) that
holds every role the engine compiles, against a SQLite session - so every role
is proven by rows, not by the shape of a schema - and on the library's two
entities, which the agent API serves.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.exceptions import QueryError
from app.engine.query import (
    FILTER_VALUES_MAX,
    WHERE_MAX,
    Column,
    Entity,
    Query,
    _fold,
    _fragment_ranking,
    as_dependency,
    believable_span,
    rank_sort_literal,
    spread_year,
    today_kst,
)
from app.models.base import Base
from app.schemas.library.holding import ENTITY as HOLDING
from app.schemas.library.query import EDGES, ENTITIES
from app.schemas.library.title import ENTITY as TITLE
from app.schemas.library.title import LibraryTitleQueryFilter, LibraryTitleRankFilter
from tests.engine.sample import (
    LETTERED_QUERY,
    PARENT,
    PARENT_QUERY,
    ROW,
    ROW_QUERY,
    SampleBase,
    SampleParent,
    SampleRow,
    SampleTag,
)


RowFilter = ROW.filter_model("RowFilter")
RowRank = ROW.rank_model("RowRank", RowFilter)
ParentFilter = PARENT.filter_model("ParentFilter")
ParentRank = PARENT.rank_model("ParentRank", ParentFilter)


def _filter(**fields: object) -> BaseModel:
    return RowFilter.model_validate(fields)


def _rank(**fields: object) -> BaseModel:
    return RowRank.model_validate(fields)


def _row(
    code: str, name: str | None = None, amount: str | None = None, **columns: Any
) -> SampleRow:
    return SampleRow(
        code=code, name=name, amount=None if amount is None else Decimal(amount), **columns
    )


@pytest.fixture()
async def sample(engine) -> async_sessionmaker[AsyncSession]:
    """The sample tables on the test engine, and a session factory over them."""
    async with engine.begin() as conn:
        await conn.run_sync(SampleBase.metadata.create_all)
    return async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


def _names(rows) -> list[str]:
    return [str(row.name) for row in rows]


def test_roles_are_read_off_the_model_by_type_and_suffix() -> None:
    """A number is a range, a `_yn` the closed pair, a `_date` two bounds, a string a fragment.

    Only the exceptions are written: the exact columns and their sources, the
    hidden and the virtual ones. The audit columns are never query columns.
    """
    roles = {column.name: column.role for column in ROW.columns()}
    assert roles["amount"] == roles["quantity"] == "number"
    assert roles["approved_yn"] == "exact" and ROW.column("approved_yn").values == ("Y", "N")
    assert roles["recorded_date"] == "date"
    assert roles["recorded_year"] == "year"
    assert roles["recorded_month"] == "month"
    assert roles["name"] == "text"
    assert roles["source_updated_at"] == "stamp"
    assert roles["kind"] == "exact" and ROW.column("kind").values == ("a", "b")
    assert ROW.column("parent_code").source == "sample_parent.code"
    assert roles["tagged"] == "flag"
    assert "digest" not in roles
    assert "id" not in roles and "created_at" not in roles
    assert ROW.names("number") == ("amount", "quantity")
    manifest = ROW.manifest()
    assert manifest["table"] == "sample_row"
    assert manifest["facets"] == ["kind", "category", "recorded_year"]
    assert manifest["hidden"] == {"digest": "a row's fingerprint, no reader's question"}
    assert manifest["key"] == ["code"]
    kinds = next(c for c in manifest["columns"] if c["name"] == "kind")
    assert kinds["values"] == ["a", "b"]
    facets = ROW.facets_model("RowFacets").model_fields
    assert set(facets) == {"kind", "category", "recorded_year"}
    assert "approved_yn" in str(ROW.sort_literal()) and "tagged" not in str(ROW.sort_literal())


def test_the_library_entities_are_declared_over_their_tables() -> None:
    """The two entities the agent reads: counts are numbers, the subject and branch facets.

    Every `library_*` table that is no ledger is an entity's: a derived table no
    entity declares is one the chat cannot reach.
    """
    titles = {column.name: column.role for column in TITLE.columns()}
    assert titles["copy_count"] == titles["latest_loan_count"] == "number"
    assert titles["published_year"] == "year"
    assert titles["subject_code"] == "exact"
    assert TITLE.manifest()["facets"] == ["published_year", "subject_code", "language_code"]
    holdings = {column.name: column.role for column in HOLDING.columns()}
    assert holdings["isbn"] == "exact" and HOLDING.column("isbn").source == "library_title.isbn"
    tables = {
        mapper.class_.__tablename__
        for mapper in Base.registry.mappers
        if mapper.class_.__tablename__.startswith("library_")
        and not mapper.class_.__tablename__.startswith("library_ledger_")
    }
    assert {entity.manifest()["table"] for entity in ENTITIES} == tables
    assert [(s.name, e.name, t.name) for s, e, t in EDGES] == [("title", "holdings", "holding")]


def test_the_filter_model_is_generated_by_role_and_refuses_what_the_entity_lacks() -> None:
    """A text is a fragment, an exact a bounded list, a date a pair of bounds, numbers one `where`.

    `where` names only the entity's own numbers and time keys, each time key in
    its own width, at most `WHERE_MAX` clauses; a field the entity does not
    have is refused, as a query parameter the route does not take is.
    """
    fields = RowFilter.model_fields
    assert {"name", "kind", "recorded_date_from", "recorded_date_to", "where", "tagged"} <= set(
        fields
    )
    assert "amount" not in fields, "a number is a where clause, not a field"
    assert "source_updated_at" not in fields, "a moment is sorted and shown, never filtered"
    parsed = _filter(where=["amount>=20", "quantity<300"], approved_yn=["N"])
    assert parsed.model_dump()["where"] == ["amount>=20", "quantity<300"]
    assert parsed.model_dump()["tagged"] is True, "a flag's declared default"
    assert _filter(where=["recorded_year>=2025", "recorded_month<202601"]).model_dump()["where"]
    with pytest.raises(ValidationError, match="recorded_year is a YYYY key, e.g. 2025"):
        _filter(where=["recorded_year>=25"])
    with pytest.raises(ValidationError, match="recorded_month is a YYYYMM key"):
        _filter(where=["recorded_month>=1"])
    for bad in (
        {"where": ["name>=1"]},
        {"where": ["nope>=1"]},
        {"where": ["amount=>1"]},
        {"where": [f"amount>{n}" for n in range(WHERE_MAX + 1)]},
        {"approved_yn": ["maybe"]},
        {"category": [f"c{n}" for n in range(FILTER_VALUES_MAX + 1)]},
        {"amount": 1},
        {"recorded_year": ["25"]},
        {"recorded_month": ["2025"]},
        {"recorded_date_from": "2025.01.01"},
    ):
        with pytest.raises(ValidationError):
            _filter(**bad)
    rank = _rank(group_by="category", measure="amount")
    assert (rank.model_dump()["aggregate"], rank.model_dump()["measure"]) == ("sum", "amount")
    with pytest.raises(ValidationError):
        _rank(group_by="name")
    # An entity with no number folds nothing but its count: no measure is offered.
    assert "measure" not in ParentRank.model_fields
    assert "where" not in ParentFilter.model_fields


def test_a_query_needs_every_virtual_column_bound() -> None:
    """A declared column no repository binds is an error at import, not a 500 at first call."""
    entity = Entity(
        name="loose",
        model=SampleRow,
        virtual=(Column("orphan", "flag", virtual=True),),
    )
    with pytest.raises(QueryError, match="orphan"):
        Query(entity, base=lambda: select(SampleRow))


@pytest.mark.asyncio
async def test_every_role_narrows_rows_and_the_page_is_stable(sample) -> None:
    """Fragment, exact list, date bounds, where clauses, time keys and the flag each cut the rows.

    A sort by any column pages stably on the key; the default order is the
    entity's, nulls last on a descending number.
    """
    async with sample() as session, session.begin():
        session.add_all(
            [
                _row(
                    "A1",
                    "돼지갈비",
                    "25.5",
                    kind="a",
                    recorded_date="20250101",
                    recorded_year="2025",
                ),
                _row(
                    "A2",
                    "돼지껍데기",
                    "30",
                    recorded_date="20260301",
                    approved_yn="Y",
                    recorded_year="2026",
                ),
                _row("A3", "두부", "8", kind="b", recorded_date="20250601", recorded_year="2025"),
                _row("A4", "물"),
                SampleTag(row_code="A1", tag="t1"),
                SampleTag(row_code="A3", tag="t2"),
            ]
        )

    async with sample() as session:
        pork = _filter(name="돼지", tagged=False)
        assert _names(await ROW_QUERY.list(session, pork, 0, 10)) == ["돼지껍데기", "돼지갈비"]
        assert await ROW_QUERY.count(session, pork) == 2
        # Two words are two fragments, both required, in any order.
        assert _names(
            await ROW_QUERY.list(session, _filter(name="껍데기 돼지", tagged=False), 0, 10)
        ) == ["돼지껍데기"]
        assert await ROW_QUERY.count(session, _filter(name="돼지 두부", tagged=False)) == 0
        amounts = _filter(where=["amount>=20", "amount<30"], tagged=False)
        assert _names(await ROW_QUERY.list(session, amounts, 0, 10)) == ["돼지갈비"]
        # The flag on by default: only the rows something is tagged on.
        assert _names(await ROW_QUERY.list(session, None, 0, 10)) == ["돼지갈비", "두부"]
        kinds = _filter(kind=["b"], approved_yn=["N"], tagged=False)
        assert _names(await ROW_QUERY.list(session, kinds, 0, 10)) == []
        window = _filter(recorded_date_from="2025-06-01", recorded_date_to="20251231", tagged=False)
        assert _names(await ROW_QUERY.list(session, window, 0, 10)) == ["두부"]
        upper = _filter(recorded_date_to="20250301", tagged=False)
        assert _names(await ROW_QUERY.list(session, upper, 0, 10)) == ["돼지갈비"]
        years = _filter(recorded_year=["2026"], tagged=False)
        assert _names(await ROW_QUERY.list(session, years, 0, 10)) == ["돼지껍데기"]
        later = _filter(where=["recorded_year>=2026"], tagged=False)
        assert _names(await ROW_QUERY.list(session, later, 0, 10)) == ["돼지껍데기"]
        months = _filter(recorded_month=["202506"], tagged=False)
        assert _names(await ROW_QUERY.list(session, months, 0, 10)) == ["두부"]
        unsorted = await ROW_QUERY.list(session, _filter(tagged=False), 0, 10)
        assert _names(unsorted) == ["돼지껍데기", "돼지갈비", "두부", "물"]
        by_amount = await ROW_QUERY.list(session, _filter(tagged=False), 0, 10, "amount", "asc")
        assert _names(by_amount) == ["물", "두부", "돼지갈비", "돼지껍데기"]
        second = await ROW_QUERY.list(session, _filter(tagged=False), 1, 1, "amount", "desc")
        assert _names(second) == ["돼지갈비"]
        assert await ROW_QUERY.count(session, _filter(tagged=False)) == 4
        first = unsorted[0]
        assert (await ROW_QUERY.get(session, first.id)).code == "A2"
        assert await ROW_QUERY.get(session, SampleRow().id or __import__("uuid").uuid4()) is None


@pytest.mark.asyncio
async def test_a_caseless_word_is_matched_by_like_and_a_cased_one_folds_case(sample) -> None:
    """`라면` is a LIKE - no case to fold, same rows - and `pork` still finds `Pork`."""
    async with sample() as session, session.begin():
        session.add_all([_row("C1", "Pork 라면", "1"), _row("C2", "우동", "2")])

    caseless = str(ROW_QUERY.narrowed(ROW_QUERY.base(), _filter(name="라면")))
    cased = str(ROW_QUERY.narrowed(ROW_QUERY.base(), _filter(name="pork")))
    assert "sample_row.name LIKE" in caseless
    assert "lower(sample_row.name) LIKE lower" in cased
    async with sample() as session:
        for word in ("라면", "pork", "PORK 라면"):
            rows = await ROW_QUERY.list(session, _filter(name=word, tagged=False), 0, 10)
            assert _names(rows) == ["Pork 라면"]


@pytest.mark.asyncio
async def test_a_folded_column_reads_past_spaces_and_dots_on_both_sides(sample) -> None:
    """`시안화 수소` finds `시안화수소`, `속대‧포엽` finds `속대·포엽` - on a declared column."""
    async with sample() as session, session.begin():
        session.add_all(
            [_row("F1", "a", note="시안화수소"), _row("F2", "b", note="속대·포엽"), _row("F3", "c")]
        )
    assert _fold("속대 ‧포엽") == "속대포엽"
    async with sample() as session:
        found = await ROW_QUERY.list(session, _filter(note="시안화 수소", tagged=False), 0, 10)
        assert _names(found) == ["a"]
        found = await ROW_QUERY.list(session, _filter(note="속대‧포엽", tagged=False), 0, 10)
        assert _names(found) == ["b"]
        # A fragment of nothing but folded characters asks nothing.
        assert await ROW_QUERY.count(session, _filter(note="·", tagged=False)) == 3


def test_a_word_shorter_than_a_trigram_is_asked_as_its_letters_too() -> None:
    """`라면` on a lettered column is "holds 라 and 면" beside the LIKE.

    The character index is read off the table, and only a word with no ASCII in
    it is asked so: `00` is in a name too often to narrow. Any dialect but
    PostgreSQL reads the letters as true - the LIKE beside them decides.
    """
    assert LETTERED_QUERY.lettered == frozenset({"name"})
    assert ROW_QUERY.lettered == frozenset()
    model = LETTERED_QUERY.entity.filter_model("LetteredFilter")

    def where(dialect: Any = None, **fields: str) -> str:
        query = LETTERED_QUERY.narrowed(LETTERED_QUERY.base(), model.model_validate(fields))
        return str(query.compile(dialect=dialect or postgresql.dialect()))

    # Cast to text[]: asyncpg binds the letters as varchar, and text[] @> varchar[] is no operator.
    assert "string_to_array(sample_lettered.name, NULL) @> CAST(ARRAY[" in where(name="라면")
    assert "AS TEXT[])" in where(name="라면")
    for word in ("00", "컵라면", "a"):
        assert "string_to_array" not in where(name=word)
    assert "string_to_array" not in where(other="라면")
    from sqlalchemy.dialects import sqlite

    assert "string_to_array" not in where(sqlite.dialect(), name="라면")


@pytest.mark.asyncio
async def test_a_ranking_folds_a_measure_per_group_and_orders_by_what_it_folded(sample) -> None:
    """Count with no measure; sum/avg/max with one; largest first unless sorted by key.

    A year or month group runs oldest first; a group of NULL keys is one group
    of its own; a declared label reads beside the key; the facets are each
    facet column's own values, NULL left out, a year newest first.
    """
    async with sample() as session, session.begin():
        session.add_all(
            [
                _row(
                    "B1",
                    "a",
                    "10",
                    category="meat",
                    recorded_year="2024",
                    recorded_date="20240105",
                    kind="a",
                ),
                _row(
                    "B2", "b", "30", category="meat", recorded_year="2025", recorded_date="20250105"
                ),
                _row(
                    "B3", "c", "5", category="veg", recorded_year="2025", recorded_date="20250205"
                ),
                _row("B4", "d", "1"),
            ]
        )

    async with sample() as session:
        counted = _rank(group_by="category", tagged=False)
        rows = await ROW_QUERY.rank(session, counted, 0, 10)
        assert [(r.key, r.label, r.row_count, r.value) for r in rows] == [
            ("meat", "MEAT", 2, 2.0),
            ("veg", "VEG", 1, 1.0),
            (None, None, 1, 1.0),
        ]
        assert await ROW_QUERY.count_groups(session, counted) == 3
        averaged = _rank(group_by="category", measure="amount", aggregate="avg", tagged=False)
        rows = await ROW_QUERY.rank(session, averaged, 0, 2, "key", "desc")
        assert [(r.key, r.value) for r in rows] == [("veg", 5.0), ("meat", 20.0)]
        rows = await ROW_QUERY.rank(session, averaged, 0, 3, "value", "asc")
        assert [r.key for r in rows] == [None, "veg", "meat"]
        largest = await ROW_QUERY.rank(session, averaged, 0, 1)
        assert largest[0].key == "meat"
        by_year = await ROW_QUERY.rank(
            session, _rank(group_by="recorded_year", tagged=False), 0, 10
        )
        assert [r.key for r in by_year] == ["2024", "2025", None]
        by_month = _rank(group_by="recorded_month", measure="amount", aggregate="max", tagged=False)
        months = await ROW_QUERY.rank(session, by_month, 0, 10)
        assert [(r.key, r.value) for r in months] == [
            ("202401", 10.0),
            ("202501", 30.0),
            ("202502", 5.0),
            (None, 1.0),
        ]
        facets = await ROW_QUERY.facets(session)
        assert facets == {
            "kind": ["a"],
            "category": ["meat", "veg"],
            "recorded_year": ["2025", "2024"],
        }
        searched = await ROW_QUERY.facets(session, "e", ("category",))
        assert searched == {"kind": [], "category": ["veg", "meat"], "recorded_year": []}
        groups = ROW_QUERY.stream_groups(session, counted, "row_count", "desc", 10, 2)
        assert [[r.key for r in rows] async for rows in groups] == [["meat", "veg"], [None]]


def test_a_ranking_ordering_and_the_fragment_ranking_compile() -> None:
    """A facet search ranks the whole match, a prefix, the most used, then the shortest."""
    column = SampleRow.category
    plain = _fragment_ranking(column, "me")
    used = _fragment_ranking(column, "me", SampleRow.amount)
    assert len(used) == len(plain) + 1
    assert rank_sort_literal().__args__ == ("key", "row_count", "value")


@pytest.mark.asyncio
async def test_an_edge_reads_the_rows_at_its_far_end_from_one_parent(sample) -> None:
    """`list_related` walks a declared edge from one row and narrows the far end like a list.

    A many edge pages its rows; a self edge resolves through the same
    `with_parent` without a second spelling of the join; a declared link reads
    each page beside its rows.
    """
    from app.engine.relations import edges_of

    rows_edge, parent_edge = edges_of(SampleParent)
    async with sample() as session, session.begin():
        session.add_all(
            [
                SampleParent(code="P1", name="root"),
                SampleParent(code="P2", name="child", parent_code="P1"),
                _row("C1", "돼지갈비", "25", parent_code="P1"),
                _row("C2", "두부", "8", parent_code="P1"),
                _row("C3", "물", "0", parent_code="P2"),
            ]
        )

    async with sample() as session:
        parents = {p.code: p for p in (await session.execute(select(SampleParent))).scalars()}
        root = parents["P1"]
        loose = _filter(tagged=False)
        rows = await ROW_QUERY.list_related(session, root, rows_edge, loose, 0, 10)
        assert sorted(_names(rows)) == ["돼지갈비", "두부"]
        assert await ROW_QUERY.count_related(session, root, rows_edge, loose) == 2
        narrowed = _filter(name="두부", tagged=False)
        assert _names(await ROW_QUERY.list_related(session, root, rows_edge, narrowed, 0, 10)) == [
            "두부"
        ]
        assert await ROW_QUERY.count_related(session, root, rows_edge, narrowed) == 1
        streamed = ROW_QUERY.stream_related(session, root, rows_edge, loose, "name", "asc", 10, 1)
        assert [_names(rows) async for rows in streamed] == [["돼지갈비"], ["두부"]]
    async with sample() as session:
        child = (
            await session.execute(select(SampleParent).where(SampleParent.code == "P2"))
        ).scalar_one()
        up = await PARENT_QUERY.list_related(session, child, parent_edge, None, 0, 10)
        assert [(row.code, row.name) for row in up] == [("P1", "root!")]
    async with sample() as session:
        page = await PARENT_QUERY.list(session, None, 0, 10)
        assert _names(page) == ["root!", "child!"]
        assert (await PARENT_QUERY.get(session, page[0].id)).name == "root!!"


@pytest.mark.asyncio
async def test_a_whole_match_leads_an_unsorted_page(sample) -> None:
    """With no sort, the row whose text is the fragment whole comes before the default order.

    Measured on a registry list: `밀가루` paged 메밀가루 and its kin ahead of
    the 밀가루 row itself. A caller's own sort is left as it asked; a folded
    column compares the fold, and a predicate column has no whole to lead with.
    """
    async with sample() as session, session.begin():
        session.add_all(
            [
                _row("D1", "돼지갈비", "3", note="a b"),
                _row("D2", "돼지", "1", note="ab"),
                _row("D3", "흑돼지", "2", note="xab"),
            ]
        )

    async with sample() as session:
        pork = _filter(name="돼지", tagged=False)
        unsorted = await ROW_QUERY.list(session, pork, 0, 10)
        assert _names(unsorted) == ["돼지", "돼지갈비", "흑돼지"]
        by_code = await ROW_QUERY.list(session, pork, 0, 10, "code", "asc")
        assert _names(by_code) == ["돼지갈비", "돼지", "흑돼지"]
        folded = await ROW_QUERY.list(session, _filter(note="a b", tagged=False), 0, 10)
        assert _names(folded)[0] in ("돼지갈비", "돼지")
        untagged = _filter(without_tag="x", tagged=False)
        assert len(await ROW_QUERY.list(session, untagged, 0, 10)) == 3


@pytest.mark.asyncio
async def test_a_resolved_column_reads_its_names_into_values_before_every_read(sample) -> None:
    """An alias is matched as the tags filed under it in the page, count, ranking and stream alike.

    A name nothing is filed under narrows to nothing - an empty answer is not an
    absent filter, which would have widened the page to every row. An `all_of`
    column asks every value; the same resolution declared without it asks any.
    """
    async with sample() as session, session.begin():
        session.add_all(
            [
                _row("R1", "one", kind="a"),
                _row("R2", "two", kind="b"),
                _row("R3", "three", kind="a"),
                SampleTag(row_code="R1", tag="flour", alias="밀가루"),
                SampleTag(row_code="R1", tag="sugar", alias="설탕"),
                SampleTag(row_code="R2", tag="wheat", alias="밀가루"),
                SampleTag(row_code="R3", tag="sugar", alias="설탕"),
            ]
        )

    async with sample() as session:
        names = lambda rows: sorted(_names(rows))  # noqa: E731
        flour = _filter(alias=["밀가루"])
        assert names(await ROW_QUERY.list(session, flour, 0, 10)) == ["one", "two"]
        assert await ROW_QUERY.count(session, flour) == 2
        nothing = _filter(alias=["밀"])
        assert await ROW_QUERY.count(session, nothing) == 0
        both = _filter(alias=["밀가루", "설탕"])
        assert names(await ROW_QUERY.list(session, both, 0, 10)) == ["one"]
        either = _filter(any_alias=["밀가루", "설탕"])
        assert names(await ROW_QUERY.list(session, either, 0, 10)) == ["one", "three", "two"]
        assert await ROW_QUERY.count(session, _filter(any_alias=["소금"])) == 0
        both_tags = _filter(tag=["flour", "sugar"])
        assert names(await ROW_QUERY.list(session, both_tags, 0, 10)) == ["one"]
        either_kind = _filter(kind=["a", "b"])
        assert names(await ROW_QUERY.list(session, either_kind, 0, 10)) == ["one", "three", "two"]
        kinds = _rank(alias=["밀가루"], group_by="kind")
        ranked = await ROW_QUERY.rank(session, kinds, 0, 10)
        assert sorted((r.key, r.row_count) for r in ranked) == [("a", 1), ("b", 1)]
        assert await ROW_QUERY.count_groups(session, kinds) == 2
        streamed = [
            row.name
            async for rows in ROW_QUERY.stream(session, flour, None, "asc", 10, 1)
            for row in rows
        ]
        assert sorted(streamed) == ["one", "two"]


def test_a_filter_model_is_a_dependency_of_one_query_parameter_per_field() -> None:
    """The route reads one parameter per field; a bad `where` is the caller's 422, named."""
    build = as_dependency(RowFilter)
    parameters = build.__signature__.parameters  # type: ignore[attr-defined]
    assert {"name", "kind", "where", "tagged"} <= set(parameters)
    assert parameters["kind"].default.default is None
    built = build(name="a", kind=["a"], where=None, tagged=None)
    assert built.model_dump()["kind"] == ["a"]
    with pytest.raises(QueryError, match="where names no number"):
        build(where=["name>=1"])
    rank = as_dependency(LibraryTitleRankFilter)(group_by="subject_code")
    assert rank.model_dump()["group_by"] == "subject_code"


def test_a_ranking_names_the_span_it_folded_unless_it_says_its_own() -> None:
    """A ranking by anything but its year, with no year condition, folds every year unsaid."""
    assert spread_year(LibraryTitleRankFilter.model_validate({"group_by": "subject_code"})) == (
        "published_year"
    )
    for said in (
        {"group_by": "published_year"},
        {"group_by": "subject_code", "published_year": ["2024"]},
        {"group_by": "subject_code", "where": ["published_year>=2020"]},
    ):
        assert spread_year(LibraryTitleRankFilter.model_validate(said)) is None
    assert spread_year(LibraryTitleQueryFilter.model_validate({})) is None
    assert spread_year(ParentRank.model_validate({"group_by": "name"})) is None


def test_a_span_is_the_years_a_reader_can_believe() -> None:
    """Measured on the chat: a ranking said "집계 기간 0000~2103년 누적".

    A year key before `YEAR_FLOOR` or after today's year is a typo the source
    published, not the edge of the period; with none believable there is no span.
    """
    today = date(2026, 10, 7)

    assert believable_span([None, "0000", "1982", "2026", "2103"], today) == ["1982", "2026"]
    assert believable_span(["0000", "2103"], today) is None


def test_today_is_seouls_day_whatever_zone_the_process_runs_in() -> None:
    """The container runs in UTC: before 09:00 KST its own day is yesterday's."""
    assert today_kst() == datetime.now(ZoneInfo("Asia/Seoul")).date()

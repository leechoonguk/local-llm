"""LedgerStage: a whole pass in a TEMP table, written over its ledger as a set.

The contract under test is what a ledger looks like after a pass - equal to
the pass, every row the pass's, with the id a record keeps from one pass to
the next - and what the stage refuses: a pass too small to be believed.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import LedgerFloorError
from app.core.ledger import LedgerStage, scan_table
from app.models.library.ledger_title import LibraryLedgerTitle
from app.schemas.library.ledger_title import LibraryLedgerTitleCreateRequest
from app.services.library.ledger_title import NATURAL_KEY, SYNCED_COLUMNS


def _row(isbn: str, title: str = "바다의 지도", changed: str = "") -> dict[str, object]:
    """A staged row in the ledger's own column names, as the service builds it."""
    request = LibraryLedgerTitleCreateRequest.from_record(
        {"isbn": isbn, "title": title, "source_updated_at": changed}
    )
    assert request is not None
    return request.model_dump()


@asynccontextmanager
async def _pinned(engine) -> AsyncIterator[AsyncSession]:
    async with (
        engine.connect() as connection,
        AsyncSession(connection, expire_on_commit=False) as session,
    ):
        yield session


async def _replace(
    session: AsyncSession, *pages: list[dict[str, object]], actor: str, newest: str | None = None
) -> int:
    """One pass: create, stage every page, replace, drop - the service's own sequence."""
    stage = LedgerStage(session, LibraryLedgerTitle, NATURAL_KEY, SYNCED_COLUMNS, newest=newest)
    async with session.begin():
        await stage.create()
    for page in pages:
        async with session.begin():
            await stage.add(page)
    async with session.begin():
        written = await stage.replace(actor)
    async with session.begin():
        await stage.drop()
    return written


async def _ledger(session: AsyncSession) -> dict[str, LibraryLedgerTitle]:
    async with session.begin():
        rows = (await session.execute(select(LibraryLedgerTitle))).scalars().all()
        return {row.isbn: row for row in rows}


@pytest.mark.asyncio
async def test_the_ledger_after_a_pass_is_the_pass(engine) -> None:
    """Every row is the pass's - gone, changed, re-sent or new alike - under the same id."""
    async with _pinned(engine) as session:
        assert await _replace(session, [_row("A"), _row("B"), _row("C")], actor="night-1") == 3
        before = await _ledger(session)
        ids = {name: row.id for name, row in before.items()}
        assert {row.version for row in before.values()} == {1}
        assert {row.created_by for row in before.values()} == {"night-1"}

    async with _pinned(engine) as session:
        # A unchanged, B changed, C gone, D new.
        assert (
            await _replace(
                session, [_row("A"), _row("B", "별을 세는 밤"), _row("D")], actor="night-2"
            )
            == 3
        )
        after = await _ledger(session)
        assert set(after) == {"A", "B", "D"}
        assert {row.version for row in after.values()} == {1}
        assert {row.created_by for row in after.values()} == {"night-2"}
        assert {row.updated_by for row in after.values()} == {"night-2"}
        assert after["B"].title == "별을 세는 밤"
        # The id is the record's, not the night's: minted from the natural key.
        assert after["A"].id == ids["A"] and after["B"].id == ids["B"]
        assert after["D"].id not in ids.values()


def test_a_row_id_is_the_natural_key_and_nothing_else() -> None:
    """The same key gives the same id on any host; a different table or key does not."""
    stage = LedgerStage.__new__(LedgerStage)
    stage.live = LibraryLedgerTitle.__table__  # type: ignore[assignment]
    stage.natural_key = ("isbn",)
    assert stage._row_id({"isbn": "A"}) == stage._row_id({"isbn": "A"})
    assert stage._row_id({"isbn": "A"}) != stage._row_id({"isbn": "B"})
    stage.natural_key = ("a", "b")
    # Unit-separated, so ("ab", "c") is not ("a", "bc").
    assert stage._row_id({"a": "ab", "b": "c"}) != stage._row_id({"a": "a", "b": "bc"})


@pytest.mark.asyncio
async def test_a_key_the_pass_already_staged_is_skipped(engine) -> None:
    """The provider re-sends across windows; the first reading stands."""
    async with _pinned(engine) as session:
        written = await _replace(
            session, [_row("A", "first"), _row("A", "again")], [_row("A", "later")], actor="t"
        )
        assert written == 1
        assert (await _ledger(session))["A"].title == "first"


@pytest.mark.asyncio
async def test_with_a_newest_column_the_latest_reading_stands(engine) -> None:
    """A feed that sends every revision of a record: the greatest stamp wins, in a page or across.

    A reading with no stamp loses to any stamped one and never displaces one
    (in the page: A's second reading; across pages: B's third), and two
    stampless readings keep the first (C).
    """
    async with _pinned(engine) as session:
        written = await _replace(
            session,
            [
                _row("A", "old", "2016-10-23"),
                _row("A", "new", "2023-10-16"),
                _row("A", "unstamped"),
                _row("A", "older", "2019-12-02"),
                _row("B", "unstamped"),
                _row("B", "stamped", "2020-01-01"),
                _row("C", "first"),
                _row("C", "second"),
            ],
            [_row("A", "late-older", "2020-01-01"), _row("B", "late-unstamped")],
            [_row("B", "late-newer", "2021-01-01"), _row("C", "late-unstamped")],
            actor="t",
            newest="source_updated_at",
        )
        assert written == 3
        ledger = await _ledger(session)
        assert {name: row.title for name, row in ledger.items()} == {
            "A": "new",
            "B": "late-newer",
            "C": "first",
        }


@pytest.mark.asyncio
async def test_a_table_scans_back_in_key_order_by_pages(engine) -> None:
    """`scan_table` hands a table's rows back once each, ordered by key, whatever the page size."""
    async with _pinned(engine) as session:
        rows = [_row("C"), _row("A"), _row("E"), _row("B"), _row("D")]
        await _replace(session, rows, actor="pass")
        pages = [
            [row["isbn"] for row in page]
            async for page in scan_table(
                session, LibraryLedgerTitle, NATURAL_KEY, SYNCED_COLUMNS, 2
            )
        ]
        assert pages == [["A", "B"], ["C", "D"], ["E"]]
        assert [
            len(page)
            async for page in scan_table(
                session, LibraryLedgerTitle, NATURAL_KEY, SYNCED_COLUMNS, 5
            )
        ] == [5]


@pytest.mark.asyncio
async def test_a_scan_reads_only_the_rows_its_where_names(engine) -> None:
    """A derivation that is about some of a ledger's rows walks only those, still keyed."""
    async with _pinned(engine) as session:
        await _replace(session, [_row("A"), _row("B"), _row("C"), _row("D")], actor="pass")
        pages = [
            [row["isbn"] for row in page]
            async for page in scan_table(
                session,
                LibraryLedgerTitle,
                NATURAL_KEY,
                SYNCED_COLUMNS,
                2,
                where=LibraryLedgerTitle.isbn != "B",
            )
        ]
        assert pages == [["A", "C"], ["D"]]


@pytest.mark.asyncio
async def test_a_pass_under_the_floor_leaves_the_ledger_untouched(engine) -> None:
    """A feed that lost half its rows overnight is a provider's bad night, not news."""
    async with _pinned(engine) as session:
        await _replace(session, [_row("A"), _row("B"), _row("C"), _row("D")], actor="t")

    async with _pinned(engine) as session:
        stage = LedgerStage(session, LibraryLedgerTitle, NATURAL_KEY, SYNCED_COLUMNS)
        async with session.begin():
            await stage.create()
            await stage.add([_row("A")])
        with pytest.raises(LedgerFloorError, match="staged 1 rows against 4 live") as raised:
            async with session.begin():
                await stage.replace("t")
        assert (raised.value.staged, raised.value.live) == (1, 4)
        assert set(await _ledger(session)) == {"A", "B", "C", "D"}
        # The floor is the caller's to lower: a pass a reader vouches for goes in.
        async with session.begin():
            assert await stage.replace("t", floor=0) == 1
        assert set(await _ledger(session)) == {"A"}


@pytest.mark.asyncio
async def test_an_empty_ledger_has_no_floor(engine) -> None:
    """The first load has nothing to compare against and must not be refused."""
    async with _pinned(engine) as session:
        assert await _replace(session, [_row("A")], actor="t") == 1


@pytest.mark.asyncio
async def test_an_empty_pass_is_refused_even_into_an_empty_ledger(engine) -> None:
    """A feed that answered nothing is a window past the ceiling, not a first load.

    The refusal says so instead of naming the floor: no floor lets an empty
    pass in, and a reader sent to the number would lower it and be refused again.
    """
    async with _pinned(engine) as session:
        with pytest.raises(
            LedgerFloorError,
            match="staged 0 rows against 0 live, an empty pass is refused at any floor",
        ):
            await _replace(session, [], actor="t")
        assert await _ledger(session) == {}


@pytest.mark.asyncio
async def test_create_starts_empty_whatever_the_connection_holds(engine) -> None:
    """A pass that died mid-way leaves its stage on the pooled connection."""
    async with _pinned(engine) as session:
        stage = LedgerStage(session, LibraryLedgerTitle, NATURAL_KEY, SYNCED_COLUMNS)
        async with session.begin():
            await stage.create()
            await stage.add([_row("A"), _row("B")])
        # The next pass on the same connection, without a drop in between.
        async with session.begin():
            await stage.create()
            assert await stage.count() == (0, 0)

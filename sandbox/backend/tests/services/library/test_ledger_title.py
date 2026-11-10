"""LibraryLedgerTitleService tests - the ledger the title sync replaces."""

from datetime import UTC, datetime

import pytest

from app.core.exceptions import LedgerFloorError
from app.models.library.ledger_title import LibraryLedgerTitle
from app.services.library.ledger_title import LibraryLedgerTitleService
from tests.services.ledger_helpers import ledger_rows, pages


SYNCED_BY = "batch:sync_library_ledger_title"


def _record(**overrides: object) -> dict[str, object]:
    """One canonical record, in the keys the operation's fields map to."""
    record: dict[str, object] = {
        "isbn": "9788900000017",
        "title": "바다의 지도",
        "author": "한서윤",
        "publisher": "물결출판",
        "published_year": "2021",
        "subject_code": "813",
        "language_code": "kor",
        "source_updated_at": "2026-09-30 21:04:11",
    }
    record.update(overrides)
    return record


@pytest.mark.asyncio
async def test_title_after_a_second_pass_is_the_second_pass(factory, pinned) -> None:
    """A re-sent row is written again, under the id its key mints, read in the portal's dialect.

    The empty author is the portal's way of saying "none", and the stamp is
    read on the portal's clock and stored as UTC.
    """
    async with pinned() as session:
        service = LibraryLedgerTitleService(session)
        assert await service.replace_title_ledger(pages([_record()]), SYNCED_BY) == (1, 1)

    async with factory() as session:
        (first,) = await ledger_rows(session, LibraryLedgerTitle)

    async with pinned() as session:
        service = LibraryLedgerTitleService(session)
        assert await service.replace_title_ledger(
            pages([_record(author="  ", title=" 바다의 지도 (개정판) ")]), SYNCED_BY
        ) == (1, 1)

    async with factory() as session:
        (row,) = await ledger_rows(session, LibraryLedgerTitle)
        assert row.id == first.id
        assert (row.title, row.author) == ("바다의 지도 (개정판)", None)
        assert row.source_updated_at is not None
        assert row.source_updated_at.replace(tzinfo=UTC) == datetime(
            2026, 9, 30, 12, 4, 11, tzinfo=UTC
        )
        assert row.created_by == SYNCED_BY


@pytest.mark.asyncio
async def test_title_skips_records_without_a_key(factory, pinned) -> None:
    """A record missing its key cannot be matched again, so it must not be stored."""
    async with pinned() as session:
        assert await LibraryLedgerTitleService(session).replace_title_ledger(
            pages([_record(), _record(isbn=None)], [_record(isbn="  "), "not-a-record"]),
            SYNCED_BY,
        ) == (4, 1)

    async with factory() as session:
        assert len(await ledger_rows(session, LibraryLedgerTitle)) == 1


@pytest.mark.asyncio
async def test_title_pass_drops_what_the_portal_stopped_publishing(factory, pinned) -> None:
    """The fill is an overwrite: a title missing from the pass stops being a row.

    A pass under half the live rows is refused first and the ledger keeps what
    it had; `floor=0` is the caller vouching for the short pass. An empty pass
    is refused at any floor, so there is no clearing a ledger through its feed.
    """
    async with pinned() as session:
        await LibraryLedgerTitleService(session).replace_title_ledger(
            pages([_record(), _record(isbn="9788900000024"), _record(isbn="9788900000031")]),
            SYNCED_BY,
        )
    async with pinned() as session:
        with pytest.raises(LedgerFloorError):
            await LibraryLedgerTitleService(session).replace_title_ledger(
                pages([_record()]), SYNCED_BY
            )
    async with factory() as session:
        assert len(await ledger_rows(session, LibraryLedgerTitle)) == 3

    async with pinned() as session:
        assert await LibraryLedgerTitleService(session).replace_title_ledger(
            pages([_record()]), SYNCED_BY, floor=0
        ) == (1, 1)
    async with factory() as session:
        (row,) = await ledger_rows(session, LibraryLedgerTitle)
        assert row.isbn == _record()["isbn"]

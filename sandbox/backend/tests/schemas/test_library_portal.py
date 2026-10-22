"""The wire conventions every ledger fed from the library union portal reads through."""

from datetime import UTC, datetime

from pydantic import BaseModel

from app.schemas.library_portal import (
    LibraryPortalDatetime,
    LibraryPortalRecord,
    LibraryPortalText,
)


class _Record(BaseModel):
    text: LibraryPortalText = None
    stamp: LibraryPortalDatetime = None


def _stamp(wire: object) -> datetime | None:
    return _Record.model_validate({"stamp": wire}).stamp


def test_text_reads_a_sparse_column_as_absent() -> None:
    """The portal sends empty strings instead of omitting a field; they read as None."""
    assert _Record.model_validate({"text": "  바다의 지도 "}).text == "바다의 지도"
    assert _Record.model_validate({"text": "   "}).text is None
    assert _Record.model_validate({"text": None}).text is None
    assert _Record.model_validate({"text": 1234}).text is None
    assert LibraryPortalRecord.key_text(" 9788900000017 ") == "9788900000017"
    assert LibraryPortalRecord.key_text("") is None


def test_stamp_reads_the_portal_clock() -> None:
    """The stamp carries no offset; it is the portal's clock, stored as UTC."""
    assert _stamp("2026-10-01 09:30:00") == datetime(2026, 10, 1, 0, 30, tzinfo=UTC)
    assert _stamp("2026-10-01") == datetime(2026, 9, 30, 15, 0, tzinfo=UTC)


def test_stamp_is_none_for_a_portal_stamp_it_cannot_read() -> None:
    """An unreadable stamp costs the stamp, never the record."""
    assert _stamp("어제") is None
    assert _stamp("") is None


def test_stamp_leaves_a_value_that_is_not_a_portal_string_to_the_field() -> None:
    """The same schema answers the API, whose clients send ISO 8601 and datetimes."""
    assert _stamp("2026-10-01T09:30:00+09:00") == datetime(2026, 10, 1, 0, 30, tzinfo=UTC)
    given = datetime(2026, 10, 1, 0, 30, tzinfo=UTC)
    assert _Record(stamp=given).stamp == given

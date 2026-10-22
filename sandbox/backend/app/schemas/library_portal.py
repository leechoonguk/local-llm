# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from pydantic import BaseModel, BeforeValidator, ConfigDict


# ============================================================
# Constants
# ============================================================

# The library union portal states its 최종수정일시 without an offset, on the
# union's own clock. Stored as if it were UTC, every record would read nine
# hours off the portal's own page.
SOURCE_TIMEZONE = ZoneInfo("Asia/Seoul")

# The stamp forms the portal documents: the full stamp on every operation, and
# the date alone for a row the portal touched in bulk.
SOURCE_DATETIME_FORMATS = ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d")


# ============================================================
# Classes
# ============================================================


class LibraryPortalRecord(BaseModel):
    """What every ledger schema of the library union portal shares: one wire dialect.

    Named after the publisher, not after a domain: what this module knows is
    how the portal writes a record - the empty strings it sends on sparse rows
    and the clock its stamps are read on - and that is the same for every
    operation it serves. Every `library_ledger_*` schema reads through the
    types below. The knowledge is types rather than functions because a
    schema's surface is its classes: a field typed `LibraryPortalText` is
    normalised on the way in, and `from_record` hands the raw
    `record.get("<key>")` over - which is also what `check-backend-ledger`
    reads to hold the mapping to the seeded contract.
    """

    model_config = ConfigDict(extra="forbid")

    @staticmethod
    def key_text(value: object) -> str | None:
        """A natural-key part of a record, or None when the record cannot be matched again.

        A record without it is dropped where it is read rather than becoming a
        row no later pass can find; every other refusal still raises, because
        that is a contract change and not a sparse record.
        """
        return _text(value)


# ============================================================
# Functions
# ============================================================


def _text(value: object) -> str | None:
    """A portal string, or None for the empty ones it sends on sparse rows."""
    if not isinstance(value, str):
        return None
    return value.strip() or None


def _updated_at(value: object) -> object:
    """The portal's 최종수정일시 as a UTC timestamp, None for a stamp it cannot read.

    Read on the portal's clock (it states no offset) and stored as UTC, because
    a database may hand the column back without its offset - SQLite does - and
    a naive value then needs one fixed reading.

    An unreadable stamp keeps the record: the column is a reading of when the
    portal last touched the row (every pass walks the whole feed - nothing
    follows this column), and one row written in an unknown shape must not cost
    the page. A value that is not a portal string - a datetime, an ISO string
    from the API - is left to the field's own parsing.
    """
    text = _text(value)
    if text is None:
        return None if isinstance(value, str) else value
    for pattern in SOURCE_DATETIME_FORMATS:
        try:
            parsed = datetime.strptime(text, pattern)
        except ValueError:
            continue
        return parsed.replace(tzinfo=SOURCE_TIMEZONE).astimezone(UTC)
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        return None


# A portal string, None when the portal sent an empty one.
LibraryPortalText = Annotated[str | None, BeforeValidator(_text)]

# The portal's 최종수정일시, read on the portal's clock and stored as UTC.
LibraryPortalDatetime = Annotated[datetime | None, BeforeValidator(_updated_at)]

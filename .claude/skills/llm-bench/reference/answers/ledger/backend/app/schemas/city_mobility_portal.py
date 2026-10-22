# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from typing import Annotated

from pydantic import BaseModel, BeforeValidator, ConfigDict


# ============================================================
# Classes
# ============================================================


class CityMobilityPortalRecord(BaseModel):
    """What every ledger schema of the 도시 모빌리티 포털 shares: one wire dialect.

    Named after the publisher, not after a domain, as `LibraryPortalRecord` is:
    what this module knows is how that portal writes a record - the empty
    strings it sends on sparse rows, and counts that arrive as text - and that
    holds for every operation it serves. A second publisher gets a second
    dialect rather than a shared helper, because the two disagree: this portal
    stamps a bare `YYYYMMDD` date and no clock, and its blank count means "not
    stated", not zero.

    The knowledge is types rather than functions because a schema's surface is
    its classes: a field typed `CityMobilityPortalText` is normalised on the way
    in, and `from_record` hands the raw `record.get("<key>")` over - which is
    also what `check-backend-ledger` reads to hold the mapping to the seeded
    contract.
    """

    model_config = ConfigDict(extra="forbid")

    @staticmethod
    def key_text(value: object) -> str | None:
        """A natural-key part of a record, or None when the record cannot be matched again."""
        return _text(value)


# ============================================================
# Functions
# ============================================================


def _text(value: object) -> str | None:
    """A portal string, or None for the empty ones it sends on sparse rows."""
    if not isinstance(value, str):
        return None
    return value.strip() or None


def _count(value: object) -> object:
    """A published count, None when the portal left it blank.

    The portal sends 총 주차면수 as text, and as an empty string on a lot that
    does not publish one - the portal declining to say, a different fact from a
    lot with no spaces. A thousands separator is dropped; text that is not a
    number costs the reading, never the record. A value that is not a portal
    string - an int from the API - is left to the field's own parsing.
    """
    text = _text(value)
    if text is None:
        return None if isinstance(value, str) else value
    try:
        return int(text.replace(",", ""))
    except ValueError:
        return None


# A portal string, None when the portal sent an empty one.
CityMobilityPortalText = Annotated[str | None, BeforeValidator(_text)]

# A published count, None when the portal left it blank.
CityMobilityPortalCount = Annotated[int | None, BeforeValidator(_count)]

# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from typing import Annotated

from pydantic import BaseModel, BeforeValidator, ConfigDict


# ============================================================
# Classes
# ============================================================


class MobilityRecord(BaseModel):
    """What every ledger schema of the 도시 모빌리티 포털 shares: one wire dialect.

    Named after the publisher, as `MfdsRecord` is: what this module knows is
    how that portal writes a record — the empty strings it sends on sparse
    rows, and the fact that its counts arrive as text. A second publisher gets
    a second dialect rather than a shared helper, because the two disagree
    (this portal states no timestamp at all, and its blank counts mean
    "not stated" rather than zero).

    The knowledge is types rather than functions because a schema's surface is
    its classes: a field typed `MobilityText` is normalised on the way in, and
    `from_record` hands the raw `record.get("<key>")` over — which is also what
    `check-backend-ledger` reads to hold the mapping to the seeded contract.
    """

    model_config = ConfigDict(extra="forbid")

    @staticmethod
    def key_text(value: object) -> str | None:
        """A natural-key part of a record, or None when it cannot be matched again."""
        return _text(value)


# ============================================================
# Functions
# ============================================================


def _text(value: object) -> str | None:
    """A provider string, or None for the empty ones it sends on sparse rows."""
    if not isinstance(value, str):
        return None
    return value.strip() or None


def _count(value: object) -> object:
    """A published count, None when the portal left it blank.

    Measured on M120: 공영 lots state 총 주차면수 and 부설 ones frequently do
    not — the blank is the portal declining to say, which is a different fact
    from a lot with no spaces. Read as an integer so the column can be summed.
    """
    text = _text(value)
    if text is None:
        return None if isinstance(value, str) else value
    try:
        return int(text.replace(",", ""))
    except ValueError:
        return None


# A provider string, None when the portal sent an empty one.
MobilityText = Annotated[str | None, BeforeValidator(_text)]

# A published count, None when the portal left it blank.
MobilityCount = Annotated[int | None, BeforeValidator(_count)]

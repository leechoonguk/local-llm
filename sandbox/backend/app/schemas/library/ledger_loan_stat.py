# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Mapping

from pydantic import Field

from app.schemas.library_portal import LibraryPortalDatetime, LibraryPortalRecord


# ============================================================
# Constants
# ============================================================

CODE_LENGTH = 32

PERIOD_LENGTH = 8


# ============================================================
# Classes
# ============================================================


class LibraryLedgerLoanStatMutable(LibraryPortalRecord):
    """Every column a sync may refresh - the record minus its identity.

    The field names are the operation's canonical response keys
    (`search-library-loan-stat`). The counts arrive typed (INTEGER rows).
    """

    loan_count: int | None = Field(default=None, ge=0)
    reservation_count: int | None = Field(default=None, ge=0)
    source_updated_at: LibraryPortalDatetime = None


class LibraryLedgerLoanStatBase(LibraryLedgerLoanStatMutable):
    """The mutable columns plus the natural key the ledger matches on."""

    isbn: str = Field(max_length=CODE_LENGTH)
    period: str = Field(max_length=PERIOD_LENGTH)


class LibraryLedgerLoanStatCreateRequest(LibraryLedgerLoanStatBase):
    """One provider record, validated before it may become a ledger row."""

    @classmethod
    def from_record(cls, record: Mapping[str, object]) -> LibraryLedgerLoanStatCreateRequest | None:
        """Map one canonical record onto the ledger, or refuse it.

        A record missing any part of its key cannot be matched by a later pass,
        so it is dropped here. Every other refusal still raises.
        """
        isbn = cls.key_text(record.get("isbn"))
        period = cls.key_text(record.get("period"))
        if isbn is None or period is None:
            return None
        return cls.model_validate(
            {
                "isbn": isbn,
                "period": period,
                "loan_count": record.get("loan_count"),
                "reservation_count": record.get("reservation_count"),
                "source_updated_at": record.get("source_updated_at"),
            }
        )

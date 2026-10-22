# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Mapping

from pydantic import Field

from app.schemas.library_portal import LibraryPortalDatetime, LibraryPortalRecord, LibraryPortalText


# ============================================================
# Constants
# ============================================================

CODE_LENGTH = 32

NAME_LENGTH = 120


# ============================================================
# Classes
# ============================================================


class LibraryLedgerHoldingMutable(LibraryPortalRecord):
    """Every column a sync may refresh - the record minus its identity.

    The field names are the operation's canonical response keys
    (`search-library-holding`). The two counts arrive typed: the seed reads
    them as INTEGER, so a count the portal could not write is a 502 at the
    call, never a NULL here.
    """

    branch_name: LibraryPortalText = Field(default=None, max_length=NAME_LENGTH)
    call_number: LibraryPortalText = Field(default=None, max_length=NAME_LENGTH)
    copy_count: int | None = Field(default=None, ge=0)
    available_count: int | None = Field(default=None, ge=0)
    source_updated_at: LibraryPortalDatetime = None


class LibraryLedgerHoldingBase(LibraryLedgerHoldingMutable):
    """The mutable columns plus the natural key the ledger matches on."""

    isbn: str = Field(max_length=CODE_LENGTH)
    branch_code: str = Field(max_length=CODE_LENGTH)


class LibraryLedgerHoldingCreateRequest(LibraryLedgerHoldingBase):
    """One provider record, validated before it may become a ledger row."""

    @classmethod
    def from_record(cls, record: Mapping[str, object]) -> LibraryLedgerHoldingCreateRequest | None:
        """Map one canonical record onto the ledger, or refuse it.

        A record missing any part of its key cannot be matched by a later pass,
        so it is dropped here. Every other refusal still raises.
        """
        isbn = cls.key_text(record.get("isbn"))
        branch_code = cls.key_text(record.get("branch_code"))
        if isbn is None or branch_code is None:
            return None
        return cls.model_validate(
            {
                "isbn": isbn,
                "branch_code": branch_code,
                "branch_name": record.get("branch_name"),
                "call_number": record.get("call_number"),
                "copy_count": record.get("copy_count"),
                "available_count": record.get("available_count"),
                "source_updated_at": record.get("source_updated_at"),
            }
        )

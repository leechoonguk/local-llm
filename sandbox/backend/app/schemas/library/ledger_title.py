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

SHORT_LENGTH = 16


# ============================================================
# Classes
# ============================================================


class LibraryLedgerTitleMutable(LibraryPortalRecord):
    """Every column a sync may refresh - the record minus its identity.

    Declared once and inherited twice, so a column added to the ledger cannot be
    added to one list and missed in the other. The field names are the
    operation's canonical response keys (`search-library-title`).
    """

    title: LibraryPortalText = None
    author: LibraryPortalText = None
    publisher: LibraryPortalText = None
    published_year: LibraryPortalText = Field(default=None, max_length=SHORT_LENGTH)
    subject_code: LibraryPortalText = Field(default=None, max_length=SHORT_LENGTH)
    language_code: LibraryPortalText = Field(default=None, max_length=SHORT_LENGTH)
    source_updated_at: LibraryPortalDatetime = None


class LibraryLedgerTitleBase(LibraryLedgerTitleMutable):
    """The mutable columns plus the natural key the ledger matches on."""

    isbn: str = Field(max_length=CODE_LENGTH)


class LibraryLedgerTitleCreateRequest(LibraryLedgerTitleBase):
    """One provider record, validated before it may become a ledger row."""

    @classmethod
    def from_record(cls, record: Mapping[str, object]) -> LibraryLedgerTitleCreateRequest | None:
        """Map one canonical record onto the ledger, or refuse it.

        A record missing its key cannot be matched by a later pass, so it is
        dropped here rather than becoming a row no merge can find again. Every
        other refusal still raises: that is a contract change, not a sparse
        record.
        """
        isbn = cls.key_text(record.get("isbn"))
        if isbn is None:
            return None
        return cls.model_validate(
            {
                "isbn": isbn,
                "title": record.get("title"),
                "author": record.get("author"),
                "publisher": record.get("publisher"),
                "published_year": record.get("published_year"),
                "subject_code": record.get("subject_code"),
                "language_code": record.get("language_code"),
                "source_updated_at": record.get("source_updated_at"),
            }
        )

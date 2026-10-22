# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import uuid
from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import AuditMixin, Base


# ============================================================
# Constants
# ============================================================

# An ISBN-13 is 13 digits; the bound is the one every code column of this
# portal shares, wide enough for the hyphenated form a record may carry.
CODE_LENGTH = 32

# `2024`, `813`, `kor` - the short codes the catalogue picks from a list.
SHORT_LENGTH = 16


# ============================================================
# Classes
# ============================================================


class LibraryLedgerTitle(Base, AuditMixin):
    """서지 목록 원장 - our own copy of the portal's `search-library-title` feed.

    One row per edition the union catalogues, keyed by its ISBN-13 alone: the
    portal publishes one record per ISBN and the key is never empty. Title,
    author and publisher are free text; the year, the KDC class and the
    language are short codes.
    """

    __tablename__ = "library_ledger_title"
    __table_args__ = (UniqueConstraint("isbn", name="uq_library_ledger_title_natural_key"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    isbn: Mapped[str] = mapped_column(String(CODE_LENGTH))
    title: Mapped[str | None] = mapped_column(Text, default=None)
    author: Mapped[str | None] = mapped_column(Text, default=None)
    publisher: Mapped[str | None] = mapped_column(Text, default=None)
    published_year: Mapped[str | None] = mapped_column(String(SHORT_LENGTH), default=None)
    subject_code: Mapped[str | None] = mapped_column(String(SHORT_LENGTH), default=None)
    language_code: Mapped[str | None] = mapped_column(String(SHORT_LENGTH), default=None)
    source_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=None
    )

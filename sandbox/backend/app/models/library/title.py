# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import uuid
from uuid import uuid4

from sqlalchemy import Index, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import AuditMixin, Base


# ============================================================
# Constants
# ============================================================

# ISBN-13 - the same bound the ledgers use.
CODE_LENGTH = 32

# `2024`, `813`, `kor`.
SHORT_LENGTH = 16

# `202609` - the month a statistic counts.
PERIOD_LENGTH = 8

# What identifies a row across rebuilds: the ISBN, one per edition.
# Listed on the model because nothing but the derive job writes this table.
NATURAL_KEY = ("isbn",)


# ============================================================
# Classes
# ============================================================


class LibraryTitle(Base, AuditMixin):
    """One catalogued edition with what the union holds of it and how it was last borrowed.

    Derived, not fed: the derive job rebuilds it off three ledgers. Every row of
    the title ledger is a row here - a title no branch holds stays, with
    `branch_count` 0, because "catalogued and held nowhere" is a fact a reader
    asks about. The holdings ledger lends the counts (branches, copies, copies
    on the shelf), summed per ISBN; the loan ledger lends its newest month - the
    greatest `period` the ISBN has a row for - and that month's two counts.
    A holding or a statistic whose ISBN the catalogue does not carry reaches no
    row: the title is the unit, and an orphan count has nothing to describe.
    """

    __tablename__ = "library_title"
    __table_args__ = (Index("ix_library_title_subject_code", "subject_code"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    isbn: Mapped[str] = mapped_column(String(CODE_LENGTH), unique=True, index=True)
    title: Mapped[str | None] = mapped_column(Text, default=None)
    author: Mapped[str | None] = mapped_column(Text, default=None, index=True)
    publisher: Mapped[str | None] = mapped_column(Text, default=None)
    published_year: Mapped[str | None] = mapped_column(String(SHORT_LENGTH), default=None)
    subject_code: Mapped[str | None] = mapped_column(String(SHORT_LENGTH), default=None)
    language_code: Mapped[str | None] = mapped_column(String(SHORT_LENGTH), default=None)
    # Computed: how many branches hold a copy, and the copies over all of them.
    branch_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    copy_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    available_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Computed: the newest month the loan ledger counted, and its counts; NULL
    # on a title no month counted.
    latest_period: Mapped[str | None] = mapped_column(String(PERIOD_LENGTH), default=None)
    latest_loan_count: Mapped[int | None] = mapped_column(Integer, default=None)
    latest_reservation_count: Mapped[int | None] = mapped_column(Integer, default=None)

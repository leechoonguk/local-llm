# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import uuid
from uuid import uuid4

from sqlalchemy import Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import AuditMixin, Base


# ============================================================
# Constants
# ============================================================

# ISBN-13 - the same bound the ledgers use.
CODE_LENGTH = 32

# `202609` - the month a statistic counts.
PERIOD_LENGTH = 8

# What identifies a row across rebuilds: the ISBN, one per edition.
# Listed on the model because nothing but the derive job writes this table.
NATURAL_KEY = ("isbn",)


# ============================================================
# Classes
# ============================================================


class LibraryTitleShortage(Base, AuditMixin):
    """One catalogued edition somebody asked for in the latest month and no branch holds.

    Derived, not fed: the derive job rebuilds it off three ledgers - the list
    to review for purchase or transfer. The month is the loan ledger's greatest
    `period` over the whole ledger (the month the portal published last), not
    each edition's own newest month. An edition of the title ledger is kept when
    that month's loan row counts a loan or a reservation and its holding rows
    sum to no copy (no row, or only 0/NULL copies). Dropped: an edition held
    somewhere - including one whose every copy is out on loan, which is a queue,
    not a gap - an edition nobody asked for that month, and every holding or
    statistic whose ISBN the catalogue does not carry. Measured 2026-10-23 on
    the development database: 0 of 0 titles kept (the fictional portal's
    ledgers are empty until a sync runs, so the month is none and the table is
    empty).
    """

    __tablename__ = "library_title_shortage"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    isbn: Mapped[str] = mapped_column(String(CODE_LENGTH), unique=True, index=True)
    title: Mapped[str | None] = mapped_column(Text, default=None)
    author: Mapped[str | None] = mapped_column(Text, default=None)
    # Computed: the loan ledger's latest month, and the edition's counts in it
    # (a NULL the portal left read as 0).
    period: Mapped[str] = mapped_column(String(PERIOD_LENGTH))
    loan_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    reservation_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

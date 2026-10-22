# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import uuid
from uuid import uuid4

from sqlalchemy import Index, Integer, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import AuditMixin, Base


# ============================================================
# Constants
# ============================================================

# ISBN-13 and a branch's code - the same bounds the ledgers use.
CODE_LENGTH = 32

# A branch's name or a call number, as the portal prints it.
NAME_LENGTH = 120

# What identifies a row across rebuilds: the edition and the branch holding it.
# Listed on the model because nothing but the derive job writes this table.
NATURAL_KEY = ("isbn", "branch_code")


# ============================================================
# Classes
# ============================================================


class LibraryHolding(Base, AuditMixin):
    """One branch's copies of one catalogued edition, with the edition's title beside them.

    Derived, not fed: the derive job rebuilds it off the holdings ledger, one
    row per ledger row whose ISBN the catalogue carries - a holding the title
    ledger does not know has nothing to describe and reaches no row (the same
    rule `library_title` keeps). The title is lent by the title ledger when the
    row is built, so a list of a branch's shelf reads without a join.
    """

    __tablename__ = "library_holding"
    __table_args__ = (
        UniqueConstraint("isbn", "branch_code", name="uq_library_holding_natural_key"),
        Index("ix_library_holding_branch_code", "branch_code"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    isbn: Mapped[str] = mapped_column(String(CODE_LENGTH), index=True)
    branch_code: Mapped[str] = mapped_column(String(CODE_LENGTH))
    branch_name: Mapped[str | None] = mapped_column(String(NAME_LENGTH), default=None)
    call_number: Mapped[str | None] = mapped_column(String(NAME_LENGTH), default=None)
    title: Mapped[str | None] = mapped_column(Text, default=None)
    copy_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    available_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

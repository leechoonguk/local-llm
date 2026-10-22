# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import uuid
from datetime import datetime
from uuid import uuid4

from sqlalchemy import DateTime, Integer, String, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import AuditMixin, Base


# ============================================================
# Constants
# ============================================================

# ISBN-13 and the branch code - the same bound as every code column of this
# portal.
CODE_LENGTH = 32

# 지점명 and 청구기호 - short display strings the portal closes per branch.
NAME_LENGTH = 120


# ============================================================
# Classes
# ============================================================


class LibraryLedgerHolding(Base, AuditMixin):
    """지점별 소장 원장 - our own copy of the portal's `search-library-holding` feed.

    One row per (ISBN, branch) the union holds a copy of: how many copies the
    branch has and how many are on the shelf. A title no branch holds has no
    row here, which is how a reader tells "held nowhere" from "held but out".
    """

    __tablename__ = "library_ledger_holding"
    __table_args__ = (
        UniqueConstraint("isbn", "branch_code", name="uq_library_ledger_holding_natural_key"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    isbn: Mapped[str] = mapped_column(String(CODE_LENGTH), index=True)
    branch_code: Mapped[str] = mapped_column(String(CODE_LENGTH))
    branch_name: Mapped[str | None] = mapped_column(String(NAME_LENGTH), default=None)
    call_number: Mapped[str | None] = mapped_column(String(NAME_LENGTH), default=None)
    copy_count: Mapped[int | None] = mapped_column(Integer, default=None)
    available_count: Mapped[int | None] = mapped_column(Integer, default=None)
    source_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=None
    )

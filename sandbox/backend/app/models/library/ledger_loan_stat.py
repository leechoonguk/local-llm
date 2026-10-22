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

# ISBN-13 - the same bound as every code column of this portal.
CODE_LENGTH = 32

# `202609` - the month a statistic counts, YYYYMM.
PERIOD_LENGTH = 8


# ============================================================
# Classes
# ============================================================


class LibraryLedgerLoanStat(Base, AuditMixin):
    """월별 대출 통계 원장 - our own copy of the portal's `search-library-loan-stat` feed.

    One row per (ISBN, month) the union counted a loan or a reservation for,
    summed over every branch. A month with neither is not published, so a
    title with no row here was never borrowed in any published month.
    """

    __tablename__ = "library_ledger_loan_stat"
    __table_args__ = (
        UniqueConstraint("isbn", "period", name="uq_library_ledger_loan_stat_natural_key"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    isbn: Mapped[str] = mapped_column(String(CODE_LENGTH), index=True)
    period: Mapped[str] = mapped_column(String(PERIOD_LENGTH))
    loan_count: Mapped[int | None] = mapped_column(Integer, default=None)
    reservation_count: Mapped[int | None] = mapped_column(Integer, default=None)
    source_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), default=None
    )

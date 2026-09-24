# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import uuid
from uuid import uuid4

from sqlalchemy import Integer, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import AuditMixin, Base


# ============================================================
# Constants
# ============================================================

# The ledger's own widths — a derived column narrower than its source truncates
# on the first rebuild that meets a full-width value.
CODE_LENGTH = 32

# What identifies a row across passes. One barcode is one row here, unlike
# `food_barcode` where the row is the (barcode, 번호) pair: this table is about
# the barcode having more than one of them.
NATURAL_KEY = ("barcode_no",)


# ============================================================
# Classes
# ============================================================


class FoodBarcodeConflict(Base, AuditMixin):
    """One 유통바코드 that C005 publishes under more than one 품목제조보고번호.

    Derived, not fed: the derive job rebuilds it off the C005 ledger whole.

    A barcode is meant to name one product. The registry carries re-registrations
    — `food_barcode` measured 246,195 pairs over 229,040 barcodes (2026-09-12) —
    and every screen that resolves a product *by barcode* is wrong for exactly
    the barcodes in this table, so the table is the list of questions the
    barcode key cannot answer.

    `item_report_nos` keeps the numbers themselves, sorted and joined, rather
    than only the count: the count says a conflict exists, and the operator's
    next question is always which two products it is between.

    Rows whose 번호 is missing are not conflicts and are not here: an unfilled
    column is the registry not saying, which is a different fact from it saying
    two things.
    """

    __tablename__ = "food_barcode_conflict"
    __table_args__ = (UniqueConstraint("barcode_no", name="uq_food_barcode_conflict_natural_key"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    barcode_no: Mapped[str] = mapped_column(String(CODE_LENGTH), index=True)
    # How many distinct 품목제조보고번호 the registry publishes for this barcode.
    # Always two or more — a barcode with one is not a conflict and is not a row.
    item_report_count: Mapped[int] = mapped_column(Integer)
    # Those numbers, sorted and joined by ", ". `Text` because the count has no
    # published bound: it is however many times the registry was written to.
    item_report_nos: Mapped[str] = mapped_column(Text)

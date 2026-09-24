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

# Measured over the whole feed (4,820 rows, 2026-09-24), not the first page:
# 주차장코드 14, 주차장명 97, 소재지 184, 종류 12, 운영기관 96, 최종갱신일 8.
# The bounds below are those maxima rounded to the next column width the tree
# already uses; 요금 안내 is `Text` because its length is the portal's editorial
# choice (1,517 at the widest) and a bound one character short costs the window.
CODE_LENGTH = 32
NAME_LENGTH = 120
ADDRESS_LENGTH = 200
KIND_LENGTH = 32
DATE_LENGTH = 20

# What identifies a record across passes. 주차장코드 alone: 4,820 rows, 4,820
# distinct codes (whole feed, 2026-09-24).
NATURAL_KEY = ("parking_lot_code",)


# ============================================================
# Classes
# ============================================================


class FleetLedgerParkingLot(Base, AuditMixin):
    """One 공영주차장 as the 도시 모빌리티 포털 publishes it (service M120).

    A ledger: the feed's own columns, one for one, replaced whole by
    `sync_fleet_ledger_parking_lot`. Nothing is derived here — a table that is
    a function of this one is a derivation and lives beside it.

    `total_slots` is nullable on purpose: the portal leaves 총 주차면수 blank on
    lots that do not publish one, and a blank is the portal declining to say,
    not a lot with no spaces.
    """

    __tablename__ = "fleet_ledger_parking_lot"
    __table_args__ = (
        UniqueConstraint("parking_lot_code", name="uq_fleet_ledger_parking_lot_natural_key"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    parking_lot_code: Mapped[str] = mapped_column(String(CODE_LENGTH), index=True)
    parking_lot_name: Mapped[str | None] = mapped_column(String(NAME_LENGTH), default=None)
    address: Mapped[str | None] = mapped_column(String(ADDRESS_LENGTH), default=None)
    parking_kind: Mapped[str | None] = mapped_column(String(KIND_LENGTH), default=None)
    total_slots: Mapped[int | None] = mapped_column(Integer, default=None)
    charge_info: Mapped[str | None] = mapped_column(Text, default=None)
    operator_name: Mapped[str | None] = mapped_column(String(NAME_LENGTH), default=None)
    last_updated_date: Mapped[str | None] = mapped_column(String(DATE_LENGTH), default=None)

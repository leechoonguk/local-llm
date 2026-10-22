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

# Measured over the whole feed (4,820 rows, ledger_spec), not the first page.
# Codes and dates keep the measured width as their contract - a wider value is
# a contract change worth failing on:
#   주차장코드 PKLT_CD 14, 주차장 종류 PKLT_KND 12, 최종 갱신일 LAST_UPDT_DT 8.
CODE_LENGTH = 14

KIND_LENGTH = 12

DATE_LENGTH = 8

# Free text is `Text`, its measured maxima kept here as the evidence:
#   주차장명 PKLT_NM 97, 소재지 주소 ADDR 184, 운영기관명 OPER_INSTT_NM 96,
#   요금 안내 CHRGE_INFO 1,517 (a list the portal joins into one string - its
#   length is an editorial choice nobody publishes).


# ============================================================
# Classes
# ============================================================


class FleetLedgerParkingLot(Base, AuditMixin):
    """공영주차장 원장 - our own copy of the 도시 모빌리티 포털's `search-parking-lot` feed (M120).

    One row per parking lot, keyed by its 주차장코드 alone: the whole feed is
    4,820 rows under 4,820 distinct codes. Replaced whole every night by
    `sync_fleet_ledger_parking_lot`; nothing here is derived.

    `total_slot_count` is nullable on purpose: the portal sends an empty string
    for a lot that does not publish its 총 주차면수, and that is the portal
    declining to say - not a lot with no spaces.
    """

    __tablename__ = "fleet_ledger_parking_lot"
    __table_args__ = (
        UniqueConstraint("parking_lot_code", name="uq_fleet_ledger_parking_lot_natural_key"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    parking_lot_code: Mapped[str] = mapped_column(String(CODE_LENGTH))
    parking_lot_name: Mapped[str | None] = mapped_column(Text, default=None)
    address: Mapped[str | None] = mapped_column(Text, default=None)
    parking_kind: Mapped[str | None] = mapped_column(String(KIND_LENGTH), default=None)
    total_slot_count: Mapped[int | None] = mapped_column(Integer, default=None)
    charge_info: Mapped[str | None] = mapped_column(Text, default=None)
    operator_name: Mapped[str | None] = mapped_column(Text, default=None)
    last_updated_date: Mapped[str | None] = mapped_column(String(DATE_LENGTH), default=None)

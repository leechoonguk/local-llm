# ============================================================
# Imports
# ============================================================

import uuid
from uuid import uuid4

from sqlalchemy import Boolean, CheckConstraint, Integer, String, Uuid, true
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import AuditMixin, Base
from app.models.fleet.ledger_parking_lot import CODE_LENGTH


# ============================================================
# Constants
# ============================================================

HOLDER_LENGTH = 80


# ============================================================
# Classes
# ============================================================


class FleetParkingContract(Base, AuditMixin):
    """One monthly parking contract the fleet holds at a lot: where, whose, how much.

    This is the table people edit; the ledger beside it is the portal's copy.
    `parking_lot_code` names a 주차장코드 of `fleet_ledger_parking_lot` but is
    deliberately **not** a foreign key: the ledger is replaced whole every
    night, and a lot the portal drops must not delete the contract that was
    signed for it - an operator has to see the orphan to act on it. Its width
    is the ledger's own (`CODE_LENGTH`, imported - written twice, the two would
    drift), so every code the ledger can hold, a contract can name.
    """

    __tablename__ = "fleet_parking_contract"
    __table_args__ = (
        CheckConstraint("monthly_fee >= 0", name="ck_fleet_parking_contract_monthly_fee"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    parking_lot_code: Mapped[str] = mapped_column(String(CODE_LENGTH), index=True)
    holder_name: Mapped[str] = mapped_column(String(HOLDER_LENGTH))
    monthly_fee: Mapped[int] = mapped_column(Integer)
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())

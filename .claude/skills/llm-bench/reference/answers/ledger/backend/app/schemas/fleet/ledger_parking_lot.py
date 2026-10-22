# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Mapping

from pydantic import Field

from app.models.fleet.ledger_parking_lot import CODE_LENGTH, DATE_LENGTH, KIND_LENGTH
from app.schemas.city_mobility_portal import (
    CityMobilityPortalCount,
    CityMobilityPortalRecord,
    CityMobilityPortalText,
)


# ============================================================
# Classes
# ============================================================


class FleetLedgerParkingLotMutable(CityMobilityPortalRecord):
    """Every column a sync may refresh - the record minus its identity.

    Declared once and inherited twice, so a column added to the ledger cannot be
    added to one list and missed in the other. The field names are the
    operation's canonical response keys (`search-parking-lot`).
    """

    parking_lot_name: CityMobilityPortalText = None
    address: CityMobilityPortalText = None
    parking_kind: CityMobilityPortalText = Field(default=None, max_length=KIND_LENGTH)
    total_slot_count: CityMobilityPortalCount = None
    charge_info: CityMobilityPortalText = None
    operator_name: CityMobilityPortalText = None
    last_updated_date: CityMobilityPortalText = Field(default=None, max_length=DATE_LENGTH)


class FleetLedgerParkingLotBase(FleetLedgerParkingLotMutable):
    """The mutable columns plus the natural key the ledger matches on."""

    parking_lot_code: str = Field(max_length=CODE_LENGTH)


class FleetLedgerParkingLotCreateRequest(FleetLedgerParkingLotBase):
    """One provider record, validated before it may become a ledger row."""

    @classmethod
    def from_record(cls, record: Mapping[str, object]) -> FleetLedgerParkingLotCreateRequest | None:
        """Map one canonical record onto the ledger, or refuse it.

        A record missing its 주차장코드 cannot be matched by a later pass, so it
        is dropped here rather than becoming a row no pass can find again. Every
        other refusal still raises: that is a contract change, not a sparse
        record.
        """
        parking_lot_code = cls.key_text(record.get("parking_lot_code"))
        if parking_lot_code is None:
            return None
        return cls.model_validate(
            {
                "parking_lot_code": parking_lot_code,
                "parking_lot_name": record.get("parking_lot_name"),
                "address": record.get("address"),
                "parking_kind": record.get("parking_kind"),
                "total_slot_count": record.get("total_slot_count"),
                "charge_info": record.get("charge_info"),
                "operator_name": record.get("operator_name"),
                "last_updated_date": record.get("last_updated_date"),
            }
        )

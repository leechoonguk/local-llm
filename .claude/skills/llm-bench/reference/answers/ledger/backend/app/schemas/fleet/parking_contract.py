# ============================================================
# Imports
# ============================================================

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.models.fleet.ledger_parking_lot import CODE_LENGTH
from app.models.fleet.parking_contract import HOLDER_LENGTH, FleetParkingContract


# ============================================================
# Constants
# ============================================================

NAME_MIN_LENGTH = 1


# ============================================================
# Classes
# ============================================================


class FleetParkingContractBase(BaseModel):
    """Field names shared by every direction - the rules live on the requests."""

    model_config = ConfigDict(extra="forbid")

    parking_lot_code: str
    holder_name: str
    monthly_fee: int
    active: bool = True


class FleetParkingContractCreateRequest(FleetParkingContractBase):
    """Lengths mirror the columns; a negative fee is refused before the constraint is."""

    parking_lot_code: str = Field(min_length=NAME_MIN_LENGTH, max_length=CODE_LENGTH)
    holder_name: str = Field(min_length=NAME_MIN_LENGTH, max_length=HOLDER_LENGTH)
    monthly_fee: int = Field(ge=0)


class FleetParkingContractCreateInternal(FleetParkingContractBase):
    created_by: str


class FleetParkingContractReadResponse(FleetParkingContractBase):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    created_by: str | None = None
    updated_by: str | None = None
    created_at: datetime
    updated_at: datetime
    version: int


class FleetParkingContractUpdateRequest(BaseModel):
    """Every field optional. The lot is part of it: a contract moved to another lot
    is the same agreement, re-sited — not a new one."""

    model_config = ConfigDict(extra="forbid")

    parking_lot_code: str | None = Field(
        default=None, min_length=NAME_MIN_LENGTH, max_length=CODE_LENGTH
    )
    holder_name: str | None = Field(
        default=None, min_length=NAME_MIN_LENGTH, max_length=HOLDER_LENGTH
    )
    monthly_fee: int | None = Field(default=None, ge=0)
    active: bool | None = None


class FleetParkingContractUpdateInternal(FleetParkingContractUpdateRequest):
    updated_by: str


# ============================================================
# Functions
# ============================================================


def to_read(contract: FleetParkingContract) -> FleetParkingContractReadResponse:
    return FleetParkingContractReadResponse.model_validate(contract)


def to_read_list(contracts: list[FleetParkingContract]) -> list[FleetParkingContractReadResponse]:
    return [to_read(contract) for contract in contracts]

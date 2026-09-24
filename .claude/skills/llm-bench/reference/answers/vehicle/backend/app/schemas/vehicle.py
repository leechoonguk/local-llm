# ============================================================
# Imports
# ============================================================

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.models.vehicle import PLATE_LENGTH, Vehicle


# ============================================================
# Constants
# ============================================================

PLATE_MIN_LENGTH = 1


# ============================================================
# Classes
# ============================================================


class VehicleBase(BaseModel):
    """Field names shared by every direction - the rules live on the requests,
    so a row stored before a rule existed stays readable."""

    model_config = ConfigDict(extra="forbid")

    plate: str
    note: str
    grounded: bool = False
    inspected_at: datetime | None = None


class VehicleCreateRequest(VehicleBase):
    """The plate mirrors its column (`String(40)`); the note is `Text` and uncapped."""

    plate: str = Field(min_length=PLATE_MIN_LENGTH, max_length=PLATE_LENGTH)


class VehicleCreateInternal(VehicleBase):
    created_by: str


class VehicleReadResponse(VehicleBase):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    created_by: str | None = None
    updated_by: str | None = None
    created_at: datetime
    updated_at: datetime
    version: int


class VehicleUpdateRequest(BaseModel):
    """Every field optional - a PATCH names only what it changes."""

    model_config = ConfigDict(extra="forbid")

    plate: str | None = Field(default=None, min_length=PLATE_MIN_LENGTH, max_length=PLATE_LENGTH)
    note: str | None = None
    grounded: bool | None = None
    inspected_at: datetime | None = None


class VehicleUpdateInternal(VehicleUpdateRequest):
    updated_by: str


# ============================================================
# Functions
# ============================================================


def to_read(vehicle: Vehicle) -> VehicleReadResponse:
    return VehicleReadResponse.model_validate(vehicle)


def to_read_list(vehicles: list[Vehicle]) -> list[VehicleReadResponse]:
    return [to_read(vehicle) for vehicle in vehicles]

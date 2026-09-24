"""Batch job test — sync_fleet_ledger_parking_lot."""

import pytest

import app.batch.sync_fleet_ledger_parking_lot as job_module
from app.batch.sync_fleet_ledger_parking_lot import sync_fleet_ledger_parking_lot
from app.models.fleet.ledger_parking_lot import FleetLedgerParkingLot
from tests.batch.ledger_job import assert_job_fills_its_ledger


@pytest.mark.asyncio
async def test_sync_fleet_ledger_parking_lot_fills_its_ledger(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """One job, one feed, one ledger.

    `search-parking-lot`
    fills `fleet_ledger_parking_lot`.
    """
    await assert_job_fills_its_ledger(
        monkeypatch,
        sync_fleet_ledger_parking_lot,
        job_module,
        FleetLedgerParkingLot,
    )

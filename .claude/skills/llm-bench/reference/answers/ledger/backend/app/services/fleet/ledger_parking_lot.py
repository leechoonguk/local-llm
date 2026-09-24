# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import AsyncIterable, Mapping, Sequence

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ledger import DEFAULT_FLOOR, LedgerStage
from app.models.fleet.ledger_parking_lot import NATURAL_KEY, FleetLedgerParkingLot
from app.schemas.fleet.ledger_parking_lot import (
    FleetLedgerParkingLotCreateRequest,
    FleetLedgerParkingLotMutable,
)


# ============================================================
# Constants
# ============================================================

# The columns a pass may refresh — read off the mutable model, which is
# *defined* as the record minus its identity. Listed by hand instead, a column
# added to the ledger would never be staged and the sync would stop refreshing
# it silently; here the list cannot drift from the schema because it is the
# schema.
SYNCED_COLUMNS = tuple(FleetLedgerParkingLotMutable.model_fields)


# ============================================================
# Classes
# ============================================================


class FleetLedgerParkingLotService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def replace_parking_lot_ledger(
        self,
        pages: AsyncIterable[Sequence[object]],
        synced_by: str,
        *,
        floor: float = DEFAULT_FLOOR,
    ) -> tuple[int, int]:
        """Replace the ledger with one whole pass of M120; return (records read, rows written).

        The pass arrives page by page and each page commits into a stage on
        its own; the ledger itself is written over in one short transaction at
        the end (`LedgerStage.replace`), and a pass that came back under
        `floor` of the live rows is refused there. A record without 주차장코드
        is skipped where it arrives, and a code the pass sends twice counts
        once — the portal publishes 4,820 rows under 4,820 distinct codes
        (2026-09-24), so the two numbers agree on a healthy pass and diverge
        exactly when the portal starts repeating itself.

        The two answer different questions: `received` is what the provider
        handed over, `written` is what the ledger holds afterwards.
        """
        stage = LedgerStage(self.session, FleetLedgerParkingLot, NATURAL_KEY, SYNCED_COLUMNS)
        received = 0
        async with self.session.begin():
            await stage.create()
        try:
            async for page in pages:
                received += len(page)
                parsed = (
                    FleetLedgerParkingLotCreateRequest.from_record(record)
                    for record in page
                    if isinstance(record, Mapping)
                )
                rows = [data.model_dump() for data in parsed if data is not None]
                async with self.session.begin():
                    await stage.add(rows)
            async with self.session.begin():
                written = await stage.replace(synced_by, floor=floor)
        finally:
            async with self.session.begin():
                await stage.drop()
        return received, written

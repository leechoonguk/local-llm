# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import asyncio

from app.core.ledger import Feed
from app.services.batch.ledger_feed import sync_ledger
from app.services.fleet.ledger_parking_lot import FleetLedgerParkingLotService


# ============================================================
# Constants
# ============================================================

# The provider this job reads, by the code the seeds wrote. A job names an
# operation, never a URL: the path, the key, the filters and the paging family
# all live in `integration_field`.
PROVIDER_CODE = "city-mobility-portal"

# This portal caps one call at 500 rows (`ERROR-330`), and the cap is the
# width: a narrower window costs the same latency per call. It is not the food
# portal's 1000 — the number is the publisher's, not the codebase's.
PAGE_SIZE = 500

# What this portal answers past its last row: `INFO-200 해당하는 데이터가
# 없습니다`. The walk sees an empty page and stops.
END_CODES: frozenset[str] = frozenset({"INFO-200"})

# Written into `created_by`/`updated_by`: an audit trail states who wrote a
# row, and for these rows the answer is this job, not a person.
SYNCED_BY = "batch:sync_fleet_ledger_parking_lot"

# The one feed this job walks, and the one ledger it fills.
FEED = Feed(
    "search-parking-lot",
    FleetLedgerParkingLotService,
    FleetLedgerParkingLotService.replace_parking_lot_ledger,
)


# ============================================================
# Functions
# ============================================================


async def sync_fleet_ledger_parking_lot() -> int:
    """Replace this ledger with a whole pass of its 도시 모빌리티 포털 feed.

    The ledger is `fleet_ledger_parking_lot`.
    The feed is `search-parking-lot`.

    One job, one ledger: this walk has its own schedule row, its own run and
    its own steps, and no other ledger waits behind it. Pages of `PAGE_SIZE`
    rows from the first until one comes back short; the ledger after a pass
    *is* the pass.

    Measured: 4,820 rows, 10 pages (2026-09-24).

    Returns the rows the pass wrote.
    """
    return await sync_ledger(
        PROVIDER_CODE,
        FEED,
        SYNCED_BY,
        page_size=PAGE_SIZE,
        end_codes=END_CODES,
    )


if __name__ == "__main__":  # pragma: no cover — entry point, not testable logic
    total = asyncio.run(sync_fleet_ledger_parking_lot())
    print(f"Changed {total} ledger rows")

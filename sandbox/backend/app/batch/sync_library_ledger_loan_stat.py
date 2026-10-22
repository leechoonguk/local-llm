# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import asyncio

from app.core.ledger import Feed
from app.services.batch.ledger_feed import sync_ledger
from app.services.library.ledger_loan_stat import LibraryLedgerLoanStatService


# ============================================================
# Constants
# ============================================================

# The provider this job reads, by the code the seeds wrote. A job names an
# operation, never a URL: the path, the key, the filters and the paging family
# all live in `integration_field`.
PROVIDER_CODE = "library-union-portal"

# The width this feed is walked at, which is its own
# `integration_operation.page_size`: the portal documents 500 rows as the cap
# on one page and refuses a wider one (`resultCode 10`).
PAGE_SIZE = 500

# The portal has no envelope code for "no rows": a page past the last record
# is `00` with an empty `items`, which is the walk's own end rule.
END_CODES: frozenset[str] = frozenset()

# Written into `created_by`/`updated_by`: an audit trail states who wrote a
# row, and for these rows the answer is this job, not a person.
SYNCED_BY = "batch:sync_library_ledger_loan_stat"

# The one feed this job walks, and the one ledger it fills.
FEED = Feed(
    "search-library-loan-stat",
    LibraryLedgerLoanStatService,
    LibraryLedgerLoanStatService.replace_loan_stat_ledger,
)


# ============================================================
# Functions
# ============================================================


async def sync_library_ledger_loan_stat() -> int:
    """Replace this ledger with a whole pass of its library union portal feed.

    The ledger is `library_ledger_loan_stat`.
    The feed is `search-library-loan-stat`.

    One job, one ledger: this walk has its own schedule row, its own run and
    its own steps, and no other ledger waits behind it. Windows of
    `PAGE_SIZE` rows from the first until one comes back short; no cursor and
    no `total_count`, so the ledger after a pass *is* the pass.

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
    total = asyncio.run(sync_library_ledger_loan_stat())
    print(f"Changed {total} ledger rows")

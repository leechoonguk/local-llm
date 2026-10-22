# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Mapping, Sequence

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ledger import LedgerStage, scan_table, synced_columns
from app.engine.query import RankRow
from app.models.library import title_shortage as model
from app.models.library.ledger_holding import LibraryLedgerHolding
from app.models.library.ledger_loan_stat import LibraryLedgerLoanStat
from app.models.library.ledger_title import LibraryLedgerTitle
from app.models.library.title_shortage import LibraryTitleShortage
from app.repositories.library.title_shortage import LibraryTitleShortageRepository
from app.schemas.library.title_shortage import LibraryTitleShortageFacets


# ============================================================
# Constants
# ============================================================

# The ledgers are read in pages of this many rows, each a keyed index walk.
PAGE_SIZE = 1000

# Every column the model declares beyond its key and the audit trail.
SYNCED_COLUMNS = synced_columns(LibraryTitleShortage, model.NATURAL_KEY)

# What the title ledger is read for: the two columns the derived row copies.
TITLE_COLUMNS = ("title", "author")

# The holdings ledger's key and the count it lends.
HOLDING_KEY = ("isbn", "branch_code")

HOLDING_COLUMNS = ("copy_count",)

# The loan ledger's key and the two counts the latest month lends.
LOAN_STAT_KEY = ("isbn", "period")

LOAN_STAT_COLUMNS = ("loan_count", "reservation_count")


# ============================================================
# Classes
# ============================================================


class LibraryTitleShortageService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.title_shortage_repository = LibraryTitleShortageRepository(session)

    async def list_title_shortages(
        self,
        offset: int = 0,
        limit: int = 100,
        filters: BaseModel | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> Sequence[LibraryTitleShortage]:
        """One page of shortages under one narrowing - as the entity's query reads it."""
        return await self.title_shortage_repository.list(offset, limit, filters, sort, order)

    async def count_title_shortages(self, filters: BaseModel | None = None) -> int:
        return await self.title_shortage_repository.count(filters)

    async def list_title_shortage_groups(
        self,
        offset: int,
        limit: int,
        filters: BaseModel,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[RankRow]:
        """One page of the narrowing folded per value of `group_by` - a ranking's rows."""
        return await self.title_shortage_repository.list_groups(
            filters, offset, limit, sort, order
        )

    async def count_title_shortage_groups(self, filters: BaseModel) -> int:
        return await self.title_shortage_repository.count_groups(filters)

    async def list_title_shortage_facets(self) -> LibraryTitleShortageFacets:
        """The options each select of the shortage read offers - read off the rows now."""
        return LibraryTitleShortageFacets(**await self.title_shortage_repository.facets())

    async def rebuild_title_shortage(self, synced_by: str) -> int:
        """Write `library_title_shortage` as a function of the three library ledgers; return rows.

        A catalogued edition is a row when the loan ledger's latest month (its
        greatest `period`, over the whole ledger) counts a loan or a reservation
        for it and its holding rows sum to no copy. An edition whose copies are
        all out on loan (copies > 0, none available) is excluded: that is a
        queue, not a gap. Every ledger is read whole in keyed pages, the table
        is assembled in memory, staged in pages and written over in one short
        transaction (`LedgerStage.replace`, no floor: the ledgers' own floors
        already vouched for the rows this reads). An empty loan ledger has no
        latest month, and the table is then empty.
        """
        stage = LedgerStage(
            self.session, LibraryTitleShortage, model.NATURAL_KEY, SYNCED_COLUMNS
        )
        async with self.session.begin():
            await stage.create()
        try:
            async with self.session.begin():
                rows = await self._assemble()
                for start in range(0, len(rows), PAGE_SIZE):
                    await stage.add(rows[start : start + PAGE_SIZE])
                return await stage.replace(synced_by, floor=None)
        finally:
            async with self.session.begin():
                await stage.drop()

    async def _assemble(self) -> list[dict[str, object]]:
        """Every catalogued, unheld edition asked for in the latest month."""
        titles: dict[str, Mapping[str, object]] = {}
        async for page in scan_table(
            self.session, LibraryLedgerTitle, model.NATURAL_KEY, TITLE_COLUMNS, PAGE_SIZE
        ):
            for row in page:
                titles[str(row["isbn"])] = row
        copies = await self._copies(titles)
        period, stats = await self._latest_month()
        return [
            _shortage(titles[isbn], period, stat)
            for isbn, stat in stats.items()
            if _is_shortage(isbn, titles, copies, stat)
        ]

    async def _copies(self, titles: Mapping[str, object]) -> dict[str, int]:
        """The copies every branch holds, summed per catalogued ISBN."""
        copies: dict[str, int] = {}
        async for page in scan_table(
            self.session, LibraryLedgerHolding, HOLDING_KEY, HOLDING_COLUMNS, PAGE_SIZE
        ):
            for row in page:
                isbn = str(row["isbn"])
                if isbn in titles:
                    copies[isbn] = copies.get(isbn, 0) + _count(row["copy_count"])
        return copies

    async def _latest_month(self) -> tuple[str | None, dict[str, Mapping[str, object]]]:
        """The loan ledger's greatest period and every row it holds for that month.

        The scan runs in (ISBN, period) order, not period order, so the month is
        kept as it rises: a greater period discards the rows kept so far.
        """
        period: str | None = None
        stats: dict[str, Mapping[str, object]] = {}
        async for page in scan_table(
            self.session, LibraryLedgerLoanStat, LOAN_STAT_KEY, LOAN_STAT_COLUMNS, PAGE_SIZE
        ):
            for row in page:
                month = str(row["period"])
                if period is None or month > period:
                    period, stats = month, {}
                if month == period:
                    stats[str(row["isbn"])] = row
        return period, stats


# ============================================================
# Functions
# ============================================================


def _count(value: object) -> int:
    """A count as the sums read it: a NULL the portal left is none of anything."""
    return value if isinstance(value, int) else 0


def _is_shortage(
    isbn: str,
    titles: Mapping[str, object],
    copies: Mapping[str, int],
    stat: Mapping[str, object],
) -> bool:
    """The filter: catalogued, asked for in the latest month, and no copy anywhere.

    Measured 2026-10-23 on the development database: 0 of 0 titles kept (the
    ledgers are empty until a sync runs).
    """
    demand = _count(stat["loan_count"]) + _count(stat["reservation_count"])
    return isbn in titles and demand > 0 and copies.get(isbn, 0) == 0


def _shortage(
    title: Mapping[str, object], period: object, stat: Mapping[str, object]
) -> dict[str, object]:
    """The derived row: the catalogue's title and author, the month and its two counts."""
    return {
        "isbn": title["isbn"],
        "title": title.get("title"),
        "author": title.get("author"),
        "period": period,
        "loan_count": _count(stat["loan_count"]),
        "reservation_count": _count(stat["reservation_count"]),
    }

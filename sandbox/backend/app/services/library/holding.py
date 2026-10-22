# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Mapping, Sequence

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ledger import LedgerStage, scan_table, synced_columns
from app.engine.query import RankRow
from app.models.library import holding as model
from app.models.library.holding import LibraryHolding
from app.models.library.ledger_holding import LibraryLedgerHolding
from app.models.library.ledger_title import LibraryLedgerTitle
from app.repositories.library.holding import LibraryHoldingRepository
from app.schemas.library.holding import LibraryHoldingFacets


# ============================================================
# Constants
# ============================================================

# The ledgers are read in pages of this many rows, each a keyed index walk.
PAGE_SIZE = 1000

# Every column the model declares beyond its key and the audit trail.
SYNCED_COLUMNS = synced_columns(LibraryHolding, model.NATURAL_KEY)

# What the holdings ledger is read for: every column the derived row copies.
HOLDING_COLUMNS = ("branch_name", "call_number", "copy_count", "available_count")

# The title ledger's key, and the one column it lends a holding.
TITLE_KEY = ("isbn",)

TITLE_COLUMNS = ("title",)


# ============================================================
# Classes
# ============================================================


class LibraryHoldingService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.holding_repository = LibraryHoldingRepository(session)

    async def list_holdings(
        self,
        offset: int = 0,
        limit: int = 100,
        filters: BaseModel | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> Sequence[LibraryHolding]:
        """One page of holdings under one narrowing - as the entity's query reads it."""
        return await self.holding_repository.list(offset, limit, filters, sort, order)

    async def count_holdings(self, filters: BaseModel | None = None) -> int:
        return await self.holding_repository.count(filters)

    async def list_holding_groups(
        self,
        offset: int,
        limit: int,
        filters: BaseModel,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[RankRow]:
        """One page of the narrowing folded per value of `group_by` - a ranking's rows."""
        return await self.holding_repository.list_groups(filters, offset, limit, sort, order)

    async def count_holding_groups(self, filters: BaseModel) -> int:
        return await self.holding_repository.count_groups(filters)

    async def list_holding_facets(self) -> LibraryHoldingFacets:
        """The options each select of the holding read offers - read off the rows now."""
        return LibraryHoldingFacets(**await self.holding_repository.facets())

    async def rebuild_holding(self, synced_by: str) -> int:
        """Write `library_holding` as a function of the holdings and title ledgers; return its rows.

        One row per holdings-ledger row whose ISBN the title ledger carries,
        with that title lent beside it. Both ledgers are read whole in keyed
        pages, the table is assembled in memory, staged in pages and written
        over in one short transaction (`LedgerStage.replace`, no floor: the
        ledgers' own floors already vouched for the rows this reads).
        """
        stage = LedgerStage(self.session, LibraryHolding, model.NATURAL_KEY, SYNCED_COLUMNS)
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
        """Every holding of a catalogued ISBN, with the catalogue's title."""
        titles: dict[str, object] = {}
        async for page in scan_table(
            self.session, LibraryLedgerTitle, TITLE_KEY, TITLE_COLUMNS, PAGE_SIZE
        ):
            for row in page:
                titles[str(row["isbn"])] = row.get("title")
        rows: list[dict[str, object]] = []
        async for page in scan_table(
            self.session, LibraryLedgerHolding, model.NATURAL_KEY, HOLDING_COLUMNS, PAGE_SIZE
        ):
            for row in page:
                isbn = str(row["isbn"])
                if isbn in titles:
                    rows.append(_holding(row, titles[isbn]))
        return rows


# ============================================================
# Functions
# ============================================================


def _count(value: object) -> int:
    """A count as the table holds it: a NULL the portal left is none of anything."""
    return value if isinstance(value, int) else 0


def _holding(row: Mapping[str, object], title: object) -> dict[str, object]:
    """One ledger row under this table's names, with the catalogue's title lent."""
    return {
        "isbn": row["isbn"],
        "branch_code": row["branch_code"],
        "branch_name": row.get("branch_name"),
        "call_number": row.get("call_number"),
        "title": title,
        "copy_count": _count(row.get("copy_count")),
        "available_count": _count(row.get("available_count")),
    }

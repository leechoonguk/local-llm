# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Mapping, Sequence
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.core.ledger import LedgerStage, scan_table, synced_columns
from app.engine.query import RankRow
from app.models.library import title as model
from app.models.library.ledger_holding import LibraryLedgerHolding
from app.models.library.ledger_loan_stat import LibraryLedgerLoanStat
from app.models.library.ledger_title import LibraryLedgerTitle
from app.models.library.title import LibraryTitle
from app.repositories.library.title import LibraryTitleRepository
from app.schemas.library.title import (
    LibraryTitleFacets,
    LibraryTitleFilter,
    LibraryTitleQueryFacets,
)


# ============================================================
# Constants
# ============================================================

# The ledgers are read in pages of this many rows, each a keyed index walk.
PAGE_SIZE = 1000

# Every column the model declares beyond its key and the audit trail.
SYNCED_COLUMNS = synced_columns(LibraryTitle, model.NATURAL_KEY)

# What the title ledger is read for: every column the derived row copies.
TITLE_COLUMNS = (
    "title",
    "author",
    "publisher",
    "published_year",
    "subject_code",
    "language_code",
)

# The holdings ledger's key and the two counts it lends.
HOLDING_KEY = ("isbn", "branch_code")

HOLDING_COLUMNS = ("copy_count", "available_count")

# The loan ledger's key and the two counts its newest month lends.
LOAN_STAT_KEY = ("isbn", "period")

LOAN_STAT_COLUMNS = ("loan_count", "reservation_count")


# ============================================================
# Classes
# ============================================================


class LibraryTitleService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.title_repository = LibraryTitleRepository(session)

    async def get_title(self, library_title_id: UUID) -> LibraryTitle:
        title = await self.title_repository.get(library_title_id)
        if title is None:
            raise NotFoundError(library_title_id)
        return title

    async def list_titles(
        self,
        offset: int = 0,
        limit: int = 100,
        filters: LibraryTitleFilter | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[LibraryTitle]:
        return await self.title_repository.list(offset, limit, filters, sort, order)

    async def count_titles(self, filters: LibraryTitleFilter | None = None) -> int:
        return await self.title_repository.count(filters)

    async def list_title_rows(
        self,
        offset: int = 0,
        limit: int = 100,
        filters: BaseModel | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> Sequence[LibraryTitle]:
        """One page of titles under the entity's narrowing - as the agent API reads it."""
        return await self.title_repository.list_rows(offset, limit, filters, sort, order)

    async def count_title_rows(self, filters: BaseModel | None = None) -> int:
        return await self.title_repository.count_rows(filters)

    async def list_title_groups(
        self,
        offset: int,
        limit: int,
        filters: BaseModel,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[RankRow]:
        """One page of the narrowing folded per value of `group_by` - a ranking's rows."""
        return await self.title_repository.list_groups(filters, offset, limit, sort, order)

    async def count_title_groups(self, filters: BaseModel) -> int:
        return await self.title_repository.count_groups(filters)

    async def list_title_query_facets(self) -> LibraryTitleQueryFacets:
        """The values each select of the agent's title read offers - read off the rows now."""
        return LibraryTitleQueryFacets(**await self.title_repository.facets())

    async def list_title_facets(self) -> LibraryTitleFacets:
        """The values the subject and language selects offer: the table's own, read now."""
        return LibraryTitleFacets(
            subject_code=await self.title_repository.distinct_values("subject_code"),
            language_code=await self.title_repository.distinct_values("language_code"),
        )

    async def list_same_author(self, title: LibraryTitle) -> list[LibraryTitle]:
        """The other editions under this author string; none when the row names no author."""
        if title.author is None:
            return []
        return await self.title_repository.list_by_author(title.author, title.id)

    async def rebuild_title(self, synced_by: str) -> int:
        """Write `library_title` as a function of the three library ledgers; return its rows.

        Every title-ledger row becomes a row; the holdings ledger then lends
        each its branch and copy counts, and the loan ledger its newest month.
        Every ledger is read whole in keyed pages, the table is assembled in
        memory, staged in pages and written over in one short transaction
        (`LedgerStage.replace`, no floor: the ledgers' own floors already
        vouched for the rows this reads).
        """
        stage = LedgerStage(self.session, LibraryTitle, model.NATURAL_KEY, SYNCED_COLUMNS)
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
        """Every title row, keyed by ISBN, from the three ledgers."""
        rows: dict[str, dict[str, object]] = {}
        async for page in scan_table(
            self.session, LibraryLedgerTitle, model.NATURAL_KEY, TITLE_COLUMNS, PAGE_SIZE
        ):
            for row in page:
                rows[str(row["isbn"])] = _title(row)
        await self._lend_holdings(rows)
        await self._lend_loan_stats(rows)
        return list(rows.values())

    async def _lend_holdings(self, rows: dict[str, dict[str, object]]) -> None:
        """Each holding branch adds one to the branch count and its copies to the sums."""
        async for page in scan_table(
            self.session, LibraryLedgerHolding, HOLDING_KEY, HOLDING_COLUMNS, PAGE_SIZE
        ):
            for row in page:
                title = rows.get(str(row["isbn"]))
                if title is None:
                    continue
                title["branch_count"] = _count(title["branch_count"]) + 1
                title["copy_count"] = _count(title["copy_count"]) + _count(row["copy_count"])
                title["available_count"] = _count(title["available_count"]) + _count(
                    row["available_count"]
                )

    async def _lend_loan_stats(self, rows: dict[str, dict[str, object]]) -> None:
        """The newest month each title was counted in, with that month's two counts.

        The scan runs in (ISBN, period) order, so the last month read for an
        ISBN is its newest and simply overwrites the earlier ones.
        """
        async for page in scan_table(
            self.session, LibraryLedgerLoanStat, LOAN_STAT_KEY, LOAN_STAT_COLUMNS, PAGE_SIZE
        ):
            for row in page:
                title = rows.get(str(row["isbn"]))
                if title is None:
                    continue
                title["latest_period"] = row["period"]
                title["latest_loan_count"] = row["loan_count"]
                title["latest_reservation_count"] = row["reservation_count"]


# ============================================================
# Functions
# ============================================================


def _count(value: object) -> int:
    """A count as the sums read it: a NULL the portal left is none of anything."""
    return value if isinstance(value, int) else 0


def _title(row: Mapping[str, object]) -> dict[str, object]:
    """The derived row: the title ledger's columns, nothing held and nothing counted yet."""
    return {
        "isbn": row["isbn"],
        "title": row.get("title"),
        "author": row.get("author"),
        "publisher": row.get("publisher"),
        "published_year": row.get("published_year"),
        "subject_code": row.get("subject_code"),
        "language_code": row.get("language_code"),
        "branch_count": 0,
        "copy_count": 0,
        "available_count": 0,
        "latest_period": None,
        "latest_loan_count": None,
        "latest_reservation_count": None,
    }

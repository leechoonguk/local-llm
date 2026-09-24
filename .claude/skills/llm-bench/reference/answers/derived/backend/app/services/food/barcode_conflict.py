# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections import defaultdict

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.ledger import LedgerStage, scan_table, synced_columns
from app.models.food import barcode_conflict as conflict_model
from app.models.food.barcode_conflict import FoodBarcodeConflict
from app.models.food.ledger_barcode import FoodLedgerBarcode


# ============================================================
# Constants
# ============================================================

# The ledger is read in pages of this many rows, the same width its other
# reader uses: 246,195 rows, 247 pages.
PAGE_SIZE = 1000

# Every column the model declares beyond its key and the audit trail.
SYNCED_COLUMNS = synced_columns(FoodBarcodeConflict, conflict_model.NATURAL_KEY)

# How the joined numbers are written into the one column that holds them.
NUMBER_SEPARATOR = ", "


# ============================================================
# Classes
# ============================================================


class FoodBarcodeConflictService:
    """Writes `food_barcode_conflict` — the barcodes C005 gives two products."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def rebuild_barcode_conflict(self, synced_by: str) -> int:
        """Write `food_barcode_conflict` as a function of the C005 ledger; return its rows.

        A group-by rather than a copy: the ledger's row is a (barcode, 번호)
        pair and this table's row is a barcode, so the walk folds the pairs and
        keeps only the barcodes that end with more than one distinct number.

        A missing number is dropped before the fold. An unfilled column is the
        registry not saying, which is not the same fact as it saying two
        things — counting it would invent a conflict out of a blank.

        Read off the live ledger in keyed pages, staged, and written over in
        one short transaction (`LedgerStage.replace`, no floor: this table is a
        residue of the ledger and legitimately collapses to nothing when the
        registry stops disagreeing with itself).
        """
        stage = LedgerStage(
            self.session, FoodBarcodeConflict, conflict_model.NATURAL_KEY, SYNCED_COLUMNS
        )
        async with self.session.begin():
            await stage.create()
        try:
            async with self.session.begin():
                numbers: defaultdict[str, set[str]] = defaultdict(set)
                async for page in scan_table(
                    self.session,
                    FoodLedgerBarcode,
                    conflict_model.NATURAL_KEY,
                    ("item_report_no",),
                    PAGE_SIZE,
                ):
                    for record in page:
                        item_report_no = (record.get("item_report_no") or "").strip()
                        if item_report_no:
                            numbers[str(record["barcode_no"])].add(item_report_no)
                await stage.add(
                    [
                        _conflict(barcode_no, found)
                        for barcode_no, found in numbers.items()
                        if len(found) > 1
                    ]
                )
                return await stage.replace(synced_by, floor=None)
        finally:
            async with self.session.begin():
                await stage.drop()


# ============================================================
# Functions
# ============================================================


def _conflict(barcode_no: str, item_report_nos: set[str]) -> dict[str, object]:
    """One staged row: the barcode, how many numbers it carries, and which."""
    ordered = sorted(item_report_nos)
    return {
        "barcode_no": barcode_no,
        "item_report_count": len(ordered),
        "item_report_nos": NUMBER_SEPARATOR.join(ordered),
    }

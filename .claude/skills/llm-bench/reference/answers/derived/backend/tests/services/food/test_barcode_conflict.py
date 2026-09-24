"""FoodBarcodeConflictService tests — the rebuild off the C005 ledger."""

import pytest
from sqlalchemy import select

from app.models.food.barcode_conflict import FoodBarcodeConflict
from app.models.food.ledger_barcode import FoodLedgerBarcode
from app.services.food.barcode_conflict import FoodBarcodeConflictService


SYNCED_BY = "batch:derive_food_tables"


async def _conflicts(factory) -> list[FoodBarcodeConflict]:
    """The derived table, by barcode."""
    async with factory() as session:
        rows = await session.execute(
            select(FoodBarcodeConflict).order_by(FoodBarcodeConflict.barcode_no)
        )
        return list(rows.scalars().all())


@pytest.mark.asyncio
async def test_only_a_barcode_with_two_numbers_is_a_row(factory, pinned) -> None:
    """A barcode names one product; the table is where the registry disagrees.

    Two barcodes bracket the contract: one published under two different numbers
    (a row) and one published once (not a row). A barcode repeated under the
    *same* number cannot be tested from here — the ledger's natural key is the
    pair, so the registry's repetitions are already one row when they arrive.
    """
    async with factory() as session:
        session.add_all(
            [
                FoodLedgerBarcode(barcode_no="8805522061018", item_report_no="19950129282236"),
                FoodLedgerBarcode(barcode_no="8805522061018", item_report_no="20010203040506"),
                FoodLedgerBarcode(barcode_no="8805522061032", item_report_no="19950129282236"),
            ]
        )
        await session.commit()

    async with pinned() as session:
        written = await FoodBarcodeConflictService(session).rebuild_barcode_conflict(SYNCED_BY)

    assert written == 1
    rows = await _conflicts(factory)
    assert [row.barcode_no for row in rows] == ["8805522061018"]
    assert rows[0].item_report_count == 2
    assert rows[0].item_report_nos == "19950129282236, 20010203040506"
    assert rows[0].created_by == SYNCED_BY


@pytest.mark.asyncio
async def test_a_missing_number_is_not_a_second_opinion(factory, pinned) -> None:
    """An unfilled 번호 is the registry not saying — counting it invents a conflict."""
    async with factory() as session:
        session.add_all(
            [
                FoodLedgerBarcode(barcode_no="8805522061018", item_report_no="19950129282236"),
                FoodLedgerBarcode(barcode_no="8805522061018", item_report_no="   "),
            ]
        )
        await session.commit()

    async with pinned() as session:
        written = await FoodBarcodeConflictService(session).rebuild_barcode_conflict(SYNCED_BY)

    assert written == 0
    assert await _conflicts(factory) == []


@pytest.mark.asyncio
async def test_a_rerun_replaces_the_table_rather_than_adding_to_it(factory, pinned) -> None:
    """The derivation is a function of the ledger as it stands, not a history.

    A conflict the registry resolves must leave the table on the next pass, and
    a table that only ever grew would keep answering with yesterday's ledger.
    """
    async with factory() as session:
        session.add_all(
            [
                FoodLedgerBarcode(barcode_no="8805522061018", item_report_no="19950129282236"),
                FoodLedgerBarcode(barcode_no="8805522061018", item_report_no="20010203040506"),
            ]
        )
        await session.commit()
    async with pinned() as session:
        await FoodBarcodeConflictService(session).rebuild_barcode_conflict(SYNCED_BY)
    assert len(await _conflicts(factory)) == 1

    async with factory() as session:
        rows = await session.execute(
            select(FoodLedgerBarcode).where(FoodLedgerBarcode.item_report_no == "20010203040506")
        )
        for row in rows.scalars().all():
            await session.delete(row)
        await session.commit()

    async with pinned() as session:
        written = await FoodBarcodeConflictService(session).rebuild_barcode_conflict(SYNCED_BY)

    assert written == 0
    assert await _conflicts(factory) == []

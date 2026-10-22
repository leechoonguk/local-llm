"""Batch job test — sync_library_ledger_holding."""

import pytest

import app.batch.sync_library_ledger_holding as job_module
from app.batch.sync_library_ledger_holding import sync_library_ledger_holding
from app.models.library.ledger_holding import LibraryLedgerHolding
from tests.batch.ledger_job import assert_job_fills_its_ledger


@pytest.mark.asyncio
async def test_sync_library_ledger_holding_fills_its_ledger(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """One job, one feed, one ledger.

    `search-library-holding`
    fills `library_ledger_holding`.
    """
    await assert_job_fills_its_ledger(
        monkeypatch,
        sync_library_ledger_holding,
        job_module,
        LibraryLedgerHolding,
    )

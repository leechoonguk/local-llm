"""Batch job test — sync_library_ledger_title."""

import pytest

import app.batch.sync_library_ledger_title as job_module
from app.batch.sync_library_ledger_title import sync_library_ledger_title
from app.models.library.ledger_title import LibraryLedgerTitle
from tests.batch.ledger_job import assert_job_fills_its_ledger


@pytest.mark.asyncio
async def test_sync_library_ledger_title_fills_its_ledger(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """One job, one feed, one ledger.

    `search-library-title`
    fills `library_ledger_title`.
    """
    await assert_job_fills_its_ledger(
        monkeypatch,
        sync_library_ledger_title,
        job_module,
        LibraryLedgerTitle,
    )

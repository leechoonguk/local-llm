"""Batch job test — sync_library_ledger_loan_stat."""

import pytest

import app.batch.sync_library_ledger_loan_stat as job_module
from app.batch.sync_library_ledger_loan_stat import sync_library_ledger_loan_stat
from app.models.library.ledger_loan_stat import LibraryLedgerLoanStat
from tests.batch.ledger_job import assert_job_fills_its_ledger


@pytest.mark.asyncio
async def test_sync_library_ledger_loan_stat_fills_its_ledger(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """One job, one feed, one ledger.

    `search-library-loan-stat`
    fills `library_ledger_loan_stat`.
    """
    await assert_job_fills_its_ledger(
        monkeypatch,
        sync_library_ledger_loan_stat,
        job_module,
        LibraryLedgerLoanStat,
    )

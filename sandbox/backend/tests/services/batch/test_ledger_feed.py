"""The body every ledger job shares — one walk, one ledger, one step per window."""

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

import app.batch.sync_library_ledger_loan_stat as loan_stat_job
import app.batch.sync_library_ledger_title as title_job
import app.services.batch.ledger_feed as ledger_feed
from app.core.exceptions import IntegrationError
from app.models.batch.step import BatchStep
from app.models.library.ledger_loan_stat import LibraryLedgerLoanStat
from app.models.library.ledger_title import LibraryLedgerTitle
from tests.batch.ledger_job import canonical_records
from tests.batch.scripted import (
    rows,
    run_in_context,
    script_segments,
    script_walk,
    steps,
    swapped_engine,
)


RECORDS = canonical_records("search-library-title")

LOAN_STATS = canonical_records("search-library-loan-stat")


@pytest.mark.asyncio
async def test_a_refused_window_is_recorded_and_raised(monkeypatch: pytest.MonkeyPatch) -> None:
    """A refusal mid-walk ends the run, and the window it died on is a step.

    The step names the window after the last full page - the one the walk was
    asking for - because the raise carried no window of its own. The ledger is
    last week's: a pass that did not finish replaces nothing.
    """
    async with swapped_engine(ledger_feed) as engine:
        page = [record | {"isbn": f"97889{index:08d}"} for index, record in enumerate(RECORDS * 34)]
        script_walk(
            monkeypatch,
            "PAGE",
            {
                "search-library-title": [
                    page,
                    IntegrationError("library-union-portal", "search-library-title", "HTTP 503"),
                ]
            },
            page_size=len(page),
        )
        await run_in_context(engine, title_job.SYNCED_BY)

        with pytest.raises(IntegrationError):
            await title_job.sync_library_ledger_title()

        recorded = await steps(engine)
        assert [step.sequence for step in recorded] == [1, 2]
        assert recorded[1].error_code == "IntegrationError"
        assert recorded[0].range_end is not None
        assert recorded[1].range_start == recorded[0].range_end + 1
        assert await rows(engine, LibraryLedgerTitle) == []


@pytest.mark.asyncio
async def test_a_segmented_feed_walks_every_value_into_one_ledger(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A feed published one set per coordinate is walked value by value into one stage.

    The coordinate comes off the operation row, not the job - so the test
    scripts it, here as the month a loan statistic counts. Every value the
    provider answers for is walked from its own first window, and every page
    lands in one stage - so the ledger after the pass is the whole feed, not the
    last month of it. A value the provider answers nothing for is not walked at
    all, which is how next month arrives without an edit.
    """
    months = {"202607": 1, "202608": 1, "202609": 1}
    async with swapped_engine(ledger_feed) as engine:
        script_segments(monkeypatch, {"search-library-loan-stat": months})
        asked = script_walk(
            monkeypatch,
            "PAGE",
            {
                "search-library-loan-stat": {
                    "202608": [[LOAN_STATS[0] | {"period": "202608"}]],
                    "202609": [[record | {"period": "202609"} for record in LOAN_STATS]],
                }
            },
            page_size=loan_stat_job.PAGE_SIZE,
            segmentation=("period", ["202608", "202609", "202610"]),
        )

        written = await loan_stat_job.sync_library_ledger_loan_stat()

        assert [window.get("period") for _, window in asked] == ["202608", "202609"]
        # 202609 carries three records over two ISBNs, one of them twice: the
        # stage keeps one row per (ISBN, month).
        assert written == 1 + 2
        assert {row.period for row in await rows(engine, LibraryLedgerLoanStat)} == {
            "202608",
            "202609",
        }


@pytest.mark.asyncio
async def test_a_job_run_by_hand_writes_no_steps(monkeypatch: pytest.MonkeyPatch) -> None:
    """A step belongs to a run, and a hand-started job has none to belong to."""
    async with swapped_engine(ledger_feed) as engine:
        script_walk(monkeypatch, "PAGE", {"search-library-title": [RECORDS]}, page_size=500)
        ledger_feed.current_run_id.set(None)

        assert await title_job.sync_library_ledger_title() == len(RECORDS)

        factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
        async with factory() as session:
            assert (await session.execute(select(BatchStep))).scalars().all() == []

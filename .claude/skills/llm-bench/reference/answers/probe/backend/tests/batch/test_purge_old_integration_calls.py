"""Batch job tests — purge_old_integration_calls against an in-memory engine."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.models.base import Base
from app.models.integration.call import IntegrationCall
from app.repositories.integration.call import IntegrationCallRepository
from app.schemas.integration.call import IntegrationCallCreateInternal


PROVIDER = "mfds-food-safety-korea"


@pytest.fixture()
async def test_engine():
    """In-memory engine + tables, replacing app.batch.purge_old_integration_calls.engine."""
    import app.batch.purge_old_integration_calls as calls

    engine = create_async_engine(
        "sqlite+aiosqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    original = calls.engine
    calls.engine = engine
    yield engine
    calls.engine = original
    await engine.dispose()


def _logged(operation_code: str) -> IntegrationCallCreateInternal:
    """One answered call, as the client records it after an exchange."""
    return IntegrationCallCreateInternal(
        provider_code=PROVIDER,
        operation_code=operation_code,
        method="GET",
        url=f"https://api.example/{operation_code}",
        request_headers={"accept": "application/json"},
        status_code=200,
        outcome="SUCCESS",
        duration_ms=12,
        attempts=1,
        created_by="tester",
    )


async def _call(factory, *, operation_code: str, days_ago: int):
    """A logged call written the given number of days ago."""
    async with factory() as session:
        row = await IntegrationCallRepository(session).create(_logged(operation_code))
        await session.commit()
        call_id = row.id
    async with factory() as session:
        await session.execute(
            update(IntegrationCall)
            .where(IntegrationCall.id == call_id)
            .values(created_at=datetime.now(UTC) - timedelta(days=days_ago))
        )
        await session.commit()
    return call_id


@pytest.mark.asyncio
async def test_purge_deletes_old_rows_and_keeps_what_is_inside_the_window(test_engine) -> None:
    """The cutoff reads when the row was written, which is a call's only age.

    Two rows bracket the contract: one past the window (goes) and one inside it
    (stays). The log's whole purpose is the recent exchange, so a purge that
    reached into the window would delete the evidence an incident asks for.
    """
    from app.batch.purge_old_integration_calls import purge_old_integration_calls

    factory = async_sessionmaker(test_engine, class_=AsyncSession, expire_on_commit=False)
    old_id = await _call(factory, operation_code="search-a", days_ago=90)
    recent_id = await _call(factory, operation_code="search-b", days_ago=3)

    deleted = await purge_old_integration_calls()

    assert deleted == 1
    async with factory() as session:
        assert await session.get(IntegrationCall, old_id) is None
        assert await session.get(IntegrationCall, recent_id) is not None


@pytest.mark.asyncio
async def test_a_row_that_vanished_between_the_phases_does_not_stop_the_pass(test_engine) -> None:
    """Read and write are separate sessions, so the list can go stale.

    A row deleted in between raises NotFoundError from the service; the job
    skips it and keeps going, because one missing row is not a reason to leave
    the rest of the night's log in place.
    """
    import app.batch.purge_old_integration_calls as job

    factory = async_sessionmaker(test_engine, class_=AsyncSession, expire_on_commit=False)
    first = await _call(factory, operation_code="search-a", days_ago=90)
    second = await _call(factory, operation_code="search-b", days_ago=91)

    original_find = job.IntegrationCallService.find_calls_created_before

    async def find_then_vanish(self, cutoff):
        found = await original_find(self, cutoff)
        async with factory() as session:
            row = await session.get(IntegrationCall, first)
            if row is not None:
                await session.delete(row)
                await session.commit()
        return found

    job.IntegrationCallService.find_calls_created_before = find_then_vanish
    try:
        deleted = await job.purge_old_integration_calls()
    finally:
        job.IntegrationCallService.find_calls_created_before = original_find

    assert deleted == 1
    async with factory() as session:
        assert await session.get(IntegrationCall, second) is None


@pytest.mark.asyncio
async def test_the_retention_window_is_the_default_nobody_has_to_pass(test_engine) -> None:
    """The default is the policy: a caller that passes nothing gets 30 days."""
    from app.batch.purge_old_integration_calls import (
        DEFAULT_RETENTION_DAYS,
        purge_old_integration_calls,
    )

    factory = async_sessionmaker(test_engine, class_=AsyncSession, expire_on_commit=False)
    just_outside = await _call(
        factory, operation_code="search-a", days_ago=DEFAULT_RETENTION_DAYS + 1
    )
    just_inside = await _call(
        factory, operation_code="search-b", days_ago=DEFAULT_RETENTION_DAYS - 1
    )

    deleted = await purge_old_integration_calls()

    assert deleted == 1
    async with factory() as session:
        assert await session.get(IntegrationCall, just_outside) is None
        assert await session.get(IntegrationCall, just_inside) is not None

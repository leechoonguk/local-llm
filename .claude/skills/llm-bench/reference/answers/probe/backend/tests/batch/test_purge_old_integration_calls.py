"""Batch job tests — purge_old_integration_calls against an in-memory engine."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.exceptions import NotFoundError
from app.models.base import Base
from app.models.integration.call import IntegrationCall
from app.repositories.integration.call import IntegrationCallRepository
from app.services.integration.call import IntegrationCallService
from tests.services.integration.test_call import logged_call


PROVIDER = "library-union-portal"


@pytest.fixture()
async def test_engine():
    """In-memory engine + tables, replacing app.batch.purge_old_integration_calls.engine."""
    import app.batch.purge_old_integration_calls as integration_calls

    engine = create_async_engine(
        "sqlite+aiosqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    original = integration_calls.engine
    integration_calls.engine = engine
    yield engine
    integration_calls.engine = original
    await engine.dispose()


async def _call(factory, operation: str, *, days_ago: int) -> None:
    """A call logged the given number of days ago."""
    async with factory() as session:
        call = await IntegrationCallRepository(session).create(logged_call(PROVIDER, operation))
        await session.commit()
        await session.execute(
            update(IntegrationCall)
            .where(IntegrationCall.id == call.id)
            .values(created_at=datetime.now(UTC) - timedelta(days=days_ago))
        )
        await session.commit()


@pytest.mark.asyncio
async def test_purge_deletes_calls_past_the_window_and_keeps_recent(test_engine) -> None:
    """One call past the thirty days goes, one inside it stays."""
    factory = async_sessionmaker(test_engine, class_=AsyncSession, expire_on_commit=False)
    await _call(factory, "old", days_ago=45)
    await _call(factory, "recent", days_ago=5)

    from app.batch.purge_old_integration_calls import purge_old_integration_calls

    assert await purge_old_integration_calls() == 1

    async with factory() as session:
        remaining = list((await session.execute(select(IntegrationCall))).scalars().all())
    assert [call.operation_code for call in remaining] == ["recent"]


@pytest.mark.asyncio
async def test_purge_skips_a_call_deleted_underneath_it(test_engine, monkeypatch) -> None:
    """A row another process already removed is a skip, not a crash."""
    factory = async_sessionmaker(test_engine, class_=AsyncSession, expire_on_commit=False)
    await _call(factory, "old", days_ago=45)

    from app.batch.purge_old_integration_calls import purge_old_integration_calls

    async def _race(self, call_id):
        raise NotFoundError(call_id)

    monkeypatch.setattr(IntegrationCallService, "delete_call", _race)

    assert await purge_old_integration_calls() == 0

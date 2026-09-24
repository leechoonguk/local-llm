"""Integration call service: the log a provider's screen reads."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from app.core.exceptions import NotFoundError
from app.models.integration.call import IntegrationCall
from app.repositories.integration.call import IntegrationCallRepository
from app.schemas.integration.call import IntegrationCallCreateInternal
from app.services.integration.call import IntegrationCallService
from app.services.integration.provider import IntegrationProviderService
from tests.services.integration.helpers import configured_integration


def logged_call(provider_code: str, operation_code: str) -> IntegrationCallCreateInternal:
    """One answered call, as the client records it after an exchange."""
    return IntegrationCallCreateInternal(
        provider_code=provider_code,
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


@pytest.mark.asyncio
async def test_calls_are_read_per_provider_newest_first(factory) -> None:
    """The page answers "what did *this* provider send, last first".

    Another provider's calls live in the same table and the log is keyed on the
    provider's code, so a read without that predicate would show a neighbour's
    traffic under this row — and an ascending order would put page one on the
    oldest call, which is never the one being asked about.
    """
    async with factory() as session:
        provider_service = IntegrationProviderService(session)
        mine = await provider_service.create_integration(configured_integration(), "tester")
        provider_id, provider_code = mine.id, mine.code
        await session.rollback()
        theirs = await provider_service.create_integration(
            configured_integration(code="other"), "tester"
        )
        other_code = theirs.code
        await session.rollback()

        calls = IntegrationCallRepository(session)
        for operation in ("first", "second"):
            await calls.create(logged_call(provider_code, operation))
        await calls.create(logged_call(other_code, "elsewhere"))
        await session.commit()

    async with factory() as session:
        service = IntegrationCallService(session)
        page = [call.operation_code for call in await service.list_provider_calls(provider_id)]
        total = await service.count_provider_calls(provider_id)

    assert page == ["second", "first"]
    assert total == 2


@pytest.mark.asyncio
async def test_calls_page_within_one_provider(factory) -> None:
    """The window is the caller's, and the total describes the unwindowed set."""
    async with factory() as session:
        created = await IntegrationProviderService(session).create_integration(
            configured_integration(), "tester"
        )
        provider_id, provider_code = created.id, created.code
        await session.rollback()
        calls = IntegrationCallRepository(session)
        for operation in ("first", "second", "third"):
            await calls.create(logged_call(provider_code, operation))
        await session.commit()

    async with factory() as session:
        service = IntegrationCallService(session)
        window = [
            call.operation_code for call in await service.list_provider_calls(provider_id, 1, 1)
        ]
        total = await service.count_provider_calls(provider_id)

    assert window == ["second"]
    assert total == 3


@pytest.mark.asyncio
async def test_unknown_provider_is_not_an_empty_log(factory) -> None:
    """An id nobody configured answers 404, not a page that reads as "never called"."""
    async with factory() as session:
        service = IntegrationCallService(session)
        with pytest.raises(NotFoundError):
            await service.list_provider_calls(uuid4())
        with pytest.raises(NotFoundError):
            await service.count_provider_calls(uuid4())


@pytest.mark.asyncio
async def test_retention_reads_every_provider_and_only_what_is_older(factory) -> None:
    """The cutoff is the table's policy, not one integration's.

    Two providers and two ages bracket the contract: retention must see both
    logs (a per-provider read would leave a deleted provider's rows growing
    forever) and must leave anything inside the window alone.
    """
    async with factory() as session:
        provider_service = IntegrationProviderService(session)
        mine = await provider_service.create_integration(configured_integration(), "tester")
        mine_code = mine.code
        await session.rollback()
        theirs = await provider_service.create_integration(
            configured_integration(code="other"), "tester"
        )
        other_code = theirs.code
        await session.rollback()

        repository = IntegrationCallRepository(session)
        old_mine = await repository.create(logged_call(mine_code, "search-a"))
        old_theirs = await repository.create(logged_call(other_code, "search-b"))
        recent = await repository.create(logged_call(mine_code, "search-c"))
        await session.flush()
        aged = datetime.now(UTC) - timedelta(days=90)
        for call_id in (old_mine.id, old_theirs.id):
            row = await session.get(IntegrationCall, call_id)
            assert row is not None
            row.created_at = aged
        await session.commit()
        recent_id = recent.id

    async with factory() as session:
        found = await IntegrationCallService(session).find_calls_created_before(
            datetime.now(UTC) - timedelta(days=30)
        )

    assert {call.provider_code for call in found} == {mine_code, other_code}
    assert recent_id not in {call.id for call in found}


@pytest.mark.asyncio
async def test_a_logged_call_is_deleted_once_and_then_is_gone(factory) -> None:
    """Deleting the same row twice is a 404, not a silent success.

    Retention walks a list it read in an earlier session, so by the time it
    deletes, a row may already be gone — the job needs to tell that apart from
    a delete that did nothing because the id was wrong.
    """
    async with factory() as session:
        provider_service = IntegrationProviderService(session)
        provider = await provider_service.create_integration(configured_integration(), "tester")
        provider_code = provider.code
        await session.rollback()
        call = await IntegrationCallRepository(session).create(
            logged_call(provider_code, "search-a")
        )
        await session.commit()
        call_id = call.id

    async with factory() as session:
        await IntegrationCallService(session).delete_call(call_id)

    async with factory() as session:
        service = IntegrationCallService(session)
        assert await service.find_calls_created_before(datetime.now(UTC) + timedelta(days=1)) == []
        # 읽기가 트랜잭션을 autobegin 한다 — 형제 테스트가 서비스 호출 사이에 rollback 하는 이유다.
        await session.rollback()
        with pytest.raises(NotFoundError):
            await service.delete_call(call_id)

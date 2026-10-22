"""LlmRepository tests — CRUD, the active finder, and clearing the other actives."""

from uuid import UUID

import pytest

from app.repositories.llm import LlmRepository
from app.schemas.llm import LlmCreateInternal, LlmUpdateInternal


def _internal(code: str, *, active: bool) -> LlmCreateInternal:
    return LlmCreateInternal(
        code=code,
        base_url="http://127.0.0.1:9090/v1",
        model="m",
        active=active,
        created_by="tester",
    )


@pytest.mark.asyncio
async def test_llm_repository_crud(factory) -> None:
    """The five operations in sequence, ending with a second delete.

    The repeated delete answering `False` is what the service turns into 404.
    """
    async with factory() as session:
        repo = LlmRepository(session)
        created = await repo.create(_internal("a", active=False))
        await session.commit()
        llm_id = created.id

        assert (await repo.get(llm_id)) is not None
        assert len(await repo.list()) == 1
        assert await repo.count() == 1

        updated = await repo.update(
            llm_id,
            LlmUpdateInternal(
                timeout_ms=1000, reasoning_effort="HIGH", max_output_tokens=64, updated_by="tester"
            ),
        )
        assert updated is not None and updated.timeout_ms == 1000
        assert (updated.reasoning_effort, updated.max_output_tokens) == ("HIGH", 64)
        missing = await repo.update(UUID(int=0), LlmUpdateInternal(updated_by="tester"))
        assert missing is None

        assert await repo.delete(llm_id) is True
        await session.commit()
        assert await repo.get(llm_id) is None
        assert await repo.delete(llm_id) is False


@pytest.mark.asyncio
async def test_update_inactive_except_leaves_one_active_row_and_bumps_the_others(factory) -> None:
    """Cleared rows move their revision, so an operator's stale edit of one conflicts.

    The clear is a Core UPDATE that never loads the rows; without the explicit
    version bump the optimistic lock would not see it.
    """
    async with factory() as session:
        repo = LlmRepository(session)
        first = await repo.create(_internal("a", active=True))
        second = await repo.create(_internal("b", active=True))
        await session.commit()
        first_version = first.version

        await repo.update_inactive_except(second.id, "tester")
        await session.commit()
        await session.refresh(first)

        assert first.active is False
        assert first.version == first_version + 1
        active = await repo.get_active()
        assert active is not None and active.id == second.id

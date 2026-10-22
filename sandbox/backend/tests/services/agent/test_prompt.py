"""AgentPromptService tests - wordings per agent, one active, and none active is unavailable."""

from __future__ import annotations

from uuid import uuid4

import pytest

from app.core.exceptions import AgentPromptMissingError, NotFoundError
from app.schemas.agent.prompt import AgentCode, AgentCreateRequest, AgentUpdateRequest
from app.services.agent.prompt import AgentPromptService


def _accepted(rules: str, codes: list[str]) -> None:
    """The router's vocabulary check, standing in: every wording passes."""


def _wording(code: AgentCode = "CHAT", *, active: bool = False) -> AgentCreateRequest:
    return AgentCreateRequest(code=code, title="t", rules="규칙", active=active)


@pytest.mark.asyncio
async def test_one_wording_per_agent_is_active_and_going_back_is_one_edit(factory) -> None:
    """Activating a wording clears the agent's other one; another agent's is left alone.

    Going back to an older wording is marking it active again - no copy made.
    """
    async with factory() as session:
        first = await AgentPromptService(session).create_prompt(
            _wording(active=True), "a", _accepted
        )
    async with factory() as session:
        other = await AgentPromptService(session).create_prompt(
            _wording("REPORT", active=True), "a", _accepted
        )
    async with factory() as session:
        second = await AgentPromptService(session).create_prompt(
            _wording(active=True), "b", _accepted
        )
    async with factory() as session:
        service = AgentPromptService(session)
        assert (await service.get_active_prompt("CHAT")).id == second.id
        assert (await service.get_active_prompt("REPORT")).id == other.id
        cleared = await service.get_prompt(first.id)
    assert (cleared.active, cleared.version, cleared.updated_by) == (False, 2, "b")

    async with factory() as session:
        await AgentPromptService(session).update_prompt(
            first.id, AgentUpdateRequest(active=True), "c", _accepted
        )
    async with factory() as session:
        assert (await AgentPromptService(session).get_active_prompt("CHAT")).id == first.id


@pytest.mark.asyncio
async def test_an_agent_with_no_active_wording_is_unavailable(factory) -> None:
    """A draft is not a wording the agent runs with: no active row is a 503 the chat words."""
    async with factory() as session:
        await AgentPromptService(session).create_prompt(_wording("COLLECTOR"), "a", _accepted)
    async with factory() as session:
        with pytest.raises(AgentPromptMissingError) as missing:
            await AgentPromptService(session).get_active_prompt("COLLECTOR")
    assert missing.value.code == "COLLECTOR"


@pytest.mark.asyncio
async def test_an_edit_raises_the_version_and_a_guessed_id_is_not_found(factory) -> None:
    """The version is what the next calls are stamped with; every id path is a 404 when unknown."""
    async with factory() as session:
        created = await AgentPromptService(session).create_prompt(
            _wording("COLLECTOR"), "a", _accepted
        )
    async with factory() as session:
        edited = await AgentPromptService(session).update_prompt(
            created.id, AgentUpdateRequest(rules="b"), "editor", _accepted
        )
    assert (edited.rules, edited.version, edited.updated_by) == ("b", 2, "editor")
    async with factory() as session:
        service = AgentPromptService(session)
        assert await service.count_prompts("COLL") == 1
        assert [row.code for row in await service.list_prompts(code="COLL")] == ["COLLECTOR"]
    async with factory() as session:
        await AgentPromptService(session).delete_prompt(created.id)
    missing = uuid4()
    for call in (
        lambda s: s.get_prompt(missing),
        lambda s: s.update_prompt(missing, AgentUpdateRequest(rules="c"), "t", _accepted),
        lambda s: s.delete_prompt(missing),
    ):
        async with factory() as session:
            with pytest.raises(NotFoundError):
                await call(AgentPromptService(session))

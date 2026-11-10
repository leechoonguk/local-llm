"""LlmService tests — every public method (success + error)."""

from uuid import uuid4

import pytest

from app.core.exceptions import LlmUnavailableError, NotFoundError
from app.schemas.llm import LlmCreateRequest, LlmUpdateRequest, to_read, to_read_list
from app.services.llm import LlmService


MISSING_UUID = uuid4()


def _request(code: str, *, active: bool = False) -> LlmCreateRequest:
    return LlmCreateRequest(
        code=code, base_url="http://127.0.0.1:9090/v1", model="m", active=active
    )


@pytest.mark.asyncio
async def test_llm_service_crud(factory) -> None:
    """Each step runs in its own session, as a request would.

    A single shared session would let the identity map answer reads that never
    reached the database. The create leaves the optional fields to their
    defaults, the read goes through the response conversion, and the update
    must leave what it did not send as it was.
    """
    async with factory() as session:
        created = await LlmService(session).create_llm(_request("a-m"), "system")
        llm_id = created.id
        assert (created.provider, created.timeout_ms) == ("OPENAI_COMPATIBLE", 180_000)

    async with factory() as session:
        svc = LlmService(session)
        assert to_read(await svc.get_llm(llm_id)).code == "a-m"
        assert [read.code for read in to_read_list(await svc.list_llms())] == ["a-m"]
        assert await svc.count_llms() == 1

    async with factory() as session:
        updated = await LlmService(session).update_llm(
            llm_id,
            LlmUpdateRequest(timeout_ms=1000, reasoning_effort="MEDIUM", max_output_tokens=900),
            "system",
        )
        assert updated.timeout_ms == 1000
        assert (updated.reasoning_effort, updated.max_output_tokens) == ("MEDIUM", 900)
        assert (updated.model, updated.thinking_mode) == ("m", "DEFAULT")
        assert updated.updated_by == "system"

    async with factory() as session:
        await LlmService(session).delete_llm(llm_id)

    async with factory() as session:
        with pytest.raises(NotFoundError):
            await LlmService(session).get_llm(llm_id)
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await LlmService(session).update_llm(
                MISSING_UUID, LlmUpdateRequest(timeout_ms=1000), "system"
            )
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await LlmService(session).delete_llm(MISSING_UUID)


@pytest.mark.asyncio
async def test_get_active_llm_follows_the_last_row_marked_active(factory) -> None:
    """The chat reads one model: none is a refusal the chat words, and a switch moves it.

    `unconfigured` rather than a 404: the chat has no row id to be wrong about,
    and the operator's fix is to mark a model active, not to find one.
    """
    async with factory() as session:
        with pytest.raises(LlmUnavailableError) as raised:
            await LlmService(session).get_active_llm()
        assert raised.value.reason == "unconfigured"

    async with factory() as session:
        first = await LlmService(session).create_llm(_request("a-m", active=True), "system")
    async with factory() as session:
        await LlmService(session).create_llm(_request("b-m", active=True), "system")
    async with factory() as session:
        assert (await LlmService(session).get_active_llm()).code == "b-m"
    async with factory() as session:
        await LlmService(session).update_llm(first.id, LlmUpdateRequest(active=True), "system")
    async with factory() as session:
        assert (await LlmService(session).get_active_llm()).code == "a-m"

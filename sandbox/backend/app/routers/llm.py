# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, status

from app.agent.roles.llm import ask_llm
from app.core.exceptions import TracingUnavailableError
from app.core.settings import settings
from app.dependencies.auth import CurrentUserDep
from app.dependencies.core import LlmModelsDep, PhoenixSpansDep
from app.dependencies.query import (
    LimitQuery,
    LlmSortQuery,
    OffsetQuery,
    OrderQuery,
    TextFilterQuery,
)
from app.dependencies.services import LlmServiceDep
from app.schemas.llm import (
    LlmCallResponse,
    LlmCreateRequest,
    LlmReadResponse,
    LlmTestRequest,
    LlmTestResponse,
    LlmUpdateRequest,
    to_read,
    to_read_list,
)
from app.schemas.page import Page


# ============================================================
# Router
# ============================================================

# The chat agent's models (rule://backend-agent). Uncached: a row is read by
# every chat turn through the service, not through this router, and a cached
# list would show an operator the model that was active a minute ago.
router = APIRouter(
    prefix="/llm",
    tags=["llm"],
    responses={404: {"description": "Not found"}},
)


@router.post("/", status_code=status.HTTP_201_CREATED)
async def create_llm(
    data: LlmCreateRequest, llm_service: LlmServiceDep, current_user: CurrentUserDep
) -> LlmReadResponse:
    return to_read(await llm_service.create_llm(data, created_by=current_user.username))


@router.get("/")
async def list_llms(
    llm_service: LlmServiceDep,
    current_user: CurrentUserDep,
    offset: OffsetQuery = 0,
    limit: LimitQuery = settings.items_per_user,
    code: TextFilterQuery = None,
    sort: LlmSortQuery = None,
    order: OrderQuery = "asc",
) -> Page[LlmReadResponse]:
    return Page(
        items=to_read_list(await llm_service.list_llms(offset, limit, code, sort, order)),
        total=await llm_service.count_llms(code),
    )


@router.get("/{llm_id}")
async def get_llm(
    llm_id: UUID, llm_service: LlmServiceDep, current_user: CurrentUserDep
) -> LlmReadResponse:
    return to_read(await llm_service.get_llm(llm_id))


@router.patch("/{llm_id}")
async def update_llm(
    llm_id: UUID,
    data: LlmUpdateRequest,
    llm_service: LlmServiceDep,
    current_user: CurrentUserDep,
) -> LlmReadResponse:
    return to_read(await llm_service.update_llm(llm_id, data, updated_by=current_user.username))


@router.delete("/{llm_id}")
async def delete_llm(
    llm_id: UUID, llm_service: LlmServiceDep, current_user: CurrentUserDep
) -> dict[str, bool]:
    await llm_service.delete_llm(llm_id)
    return {"ok": True}


@router.post("/{llm_id}/test")
async def test_llm(
    llm_id: UUID,
    data: LlmTestRequest,
    llm_service: LlmServiceDep,
    current_user: CurrentUserDep,
    llm_models: LlmModelsDep,
) -> LlmTestResponse:
    """Ask the row's model one message now - the exercise verb of the configuration.

    Active or not: an operator tries a model before switching the chat to it.
    A model that cannot answer is a 503 (`LlmUnavailableError`), the same word
    the chat would give.
    """
    llm = await llm_service.get_llm(llm_id)
    return await ask_llm(llm_models, llm, data.message)


@router.get("/{llm_id}/calls")
async def list_llm_calls(
    llm_id: UUID,
    llm_service: LlmServiceDep,
    current_user: CurrentUserDep,
    phoenix_spans: PhoenixSpansDep,
    offset: OffsetQuery = 0,
    limit: LimitQuery = settings.items_per_user,
) -> Page[LlmCallResponse]:
    """The row's model calls, newest first, read from Phoenix - chat turns and tests alike.

    Every call carries `metadata.llm_id`, so this is the row's own log with no
    table behind it. The row is loaded first so an unknown id answers 404
    rather than an empty log that reads as "never called".
    """
    await llm_service.get_llm(llm_id)
    if phoenix_spans is None:
        raise TracingUnavailableError("unconfigured", "PHOENIX_BASE_URL is not set")
    spans = await phoenix_spans.list_spans(
        span_kind="LLM", attributes={"metadata.llm_id": str(llm_id)}
    )
    return Page(
        items=[LlmCallResponse.from_span(span) for span in spans[offset : offset + limit]],
        total=len(spans),
    )

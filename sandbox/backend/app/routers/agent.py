# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, status

from app.agent.registry import DOMAIN
from app.agent.roles.prompt import AGENT_PROMPT, assembled_prompt, check_rules
from app.core.exceptions import TracingUnavailableError
from app.core.settings import settings
from app.core.tracing import PROMPT_ID_METADATA
from app.dependencies.auth import CurrentUserDep
from app.dependencies.core import PhoenixSpansDep
from app.dependencies.query import (
    AgentSortQuery,
    LimitQuery,
    OffsetQuery,
    OrderQuery,
    TextFilterQuery,
)
from app.dependencies.services import AgentPromptServiceDep, ComponentServiceDep
from app.schemas.agent.prompt import (
    AgentCallResponse,
    AgentCreateRequest,
    AgentPreviewRequest,
    AgentPreviewResponse,
    AgentReadResponse,
    AgentUpdateRequest,
    to_read,
    to_read_list,
)
from app.schemas.page import Page


# ============================================================
# Router
# ============================================================

# The agents' written instructions (rule://backend-agent), one row per agent.
# Uncached: a chat turn reads its row through the service, and an operator who
# saved an edit wants the next turn and the next preview to be the edited one.
# The rules are checked against the declared tools here, before the service
# stores them: an edit in this screen never passes `make verify`.
router = APIRouter(
    prefix="/agent",
    tags=["agent"],
    responses={404: {"description": "Not found"}},
)


@router.post("/", status_code=status.HTTP_201_CREATED)
async def create_agent(
    data: AgentCreateRequest,
    agent_prompt_service: AgentPromptServiceDep,
    current_user: CurrentUserDep,
) -> AgentReadResponse:
    return to_read(
        await agent_prompt_service.create_prompt(
            data,
            created_by=current_user.username,
            check_rules=lambda rules, codes: check_rules(rules, DOMAIN.tools, codes),
        )
    )


@router.get("/")
async def list_agents(
    agent_prompt_service: AgentPromptServiceDep,
    current_user: CurrentUserDep,
    offset: OffsetQuery = 0,
    limit: LimitQuery = settings.items_per_user,
    code: TextFilterQuery = None,
    sort: AgentSortQuery = None,
    order: OrderQuery = "asc",
) -> Page[AgentReadResponse]:
    prompts = await agent_prompt_service.list_prompts(offset, limit, code, sort, order)
    return Page(items=to_read_list(prompts), total=await agent_prompt_service.count_prompts(code))


@router.get("/{agent_prompt_id}")
async def get_agent(
    agent_prompt_id: UUID, agent_prompt_service: AgentPromptServiceDep, current_user: CurrentUserDep
) -> AgentReadResponse:
    return to_read(await agent_prompt_service.get_prompt(agent_prompt_id))


@router.patch("/{agent_prompt_id}")
async def update_agent(
    agent_prompt_id: UUID,
    data: AgentUpdateRequest,
    agent_prompt_service: AgentPromptServiceDep,
    current_user: CurrentUserDep,
) -> AgentReadResponse:
    return to_read(
        await agent_prompt_service.update_prompt(
            agent_prompt_id,
            data,
            updated_by=current_user.username,
            check_rules=lambda rules, codes: check_rules(rules, DOMAIN.tools, codes),
        )
    )


@router.delete("/{agent_prompt_id}")
async def delete_agent(
    agent_prompt_id: UUID, agent_prompt_service: AgentPromptServiceDep, current_user: CurrentUserDep
) -> dict[str, bool]:
    """Delete an agent's rules; the agent then answers `service_unavailable` until it has some."""
    await agent_prompt_service.delete_prompt(agent_prompt_id)
    return {"ok": True}


@router.post("/{agent_prompt_id}/preview")
async def preview_agent(
    agent_prompt_id: UUID,
    data: AgentPreviewRequest,
    agent_prompt_service: AgentPromptServiceDep,
    component_service: ComponentServiceDep,
    current_user: CurrentUserDep,
) -> AgentPreviewResponse:
    """The whole system prompt the agent would be given now - the exercise verb of the row.

    `rules` previews a draft instead of the saved rules, checked as a save
    would check it, so an operator reads an edit where the model reads it -
    after the common `AGENT` rules, the date and the catalog the code
    prepends and appends - before the next turn is told it.
    """
    prompt = await agent_prompt_service.get_prompt(agent_prompt_id)
    rules = data.rules if data.rules is not None else prompt.rules
    catalog = await component_service.list_enabled_components()
    check_rules(rules, DOMAIN.tools, [component.code for component in catalog])
    agent = await agent_prompt_service.get_active_prompt(AGENT_PROMPT)
    assembled = assembled_prompt(prompt, rules, agent, catalog, DOMAIN.tools)
    return AgentPreviewResponse(system_prompt=assembled)


@router.get("/{agent_prompt_id}/calls")
async def list_agent_calls(
    agent_prompt_id: UUID,
    agent_prompt_service: AgentPromptServiceDep,
    current_user: CurrentUserDep,
    phoenix_spans: PhoenixSpansDep,
    offset: OffsetQuery = 0,
    limit: LimitQuery = settings.items_per_user,
) -> Page[AgentCallResponse]:
    """Every model call these rules drove, newest first, read from Phoenix.

    Each call carries `metadata.agent_prompt_id` and the version it ran with,
    so this is the row's own log with no table behind it. The row is loaded
    first so an unknown id answers 404 rather than an empty log.
    """
    await agent_prompt_service.get_prompt(agent_prompt_id)
    if phoenix_spans is None:
        raise TracingUnavailableError("unconfigured", "PHOENIX_BASE_URL is not set")
    spans = await phoenix_spans.list_spans(
        span_kind="LLM", attributes={f"metadata.{PROMPT_ID_METADATA}": str(agent_prompt_id)}
    )
    return Page(
        items=[AgentCallResponse.from_span(span) for span in spans[offset : offset + limit]],
        total=len(spans),
    )

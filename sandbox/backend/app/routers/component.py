# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, status

from app.agent.registry import DOMAIN
from app.agent.roles.prompt import named_tools
from app.agent.screen.composite import COMPONENT_ID_ATTRIBUTE, EXPAND_SPAN_NAME, expand_component
from app.core.exceptions import COMPONENT_TOOL_NAMED_CODE, ComponentError, TracingUnavailableError
from app.core.settings import settings
from app.dependencies.auth import CurrentUserDep
from app.dependencies.core import PhoenixSpansDep, SpanFlusherDep, TracerDep
from app.dependencies.query import (
    ComponentSortQuery,
    LimitQuery,
    OffsetQuery,
    OrderQuery,
    TextFilterQuery,
)
from app.dependencies.services import ComponentServiceDep
from app.schemas.component import (
    ComponentCreateRequest,
    ComponentPreviewRequest,
    ComponentPreviewResponse,
    ComponentReadResponse,
    ComponentUpdateRequest,
    ComponentUseResponse,
    to_read,
    to_read_list,
)
from app.schemas.page import Page


# ============================================================
# Constants
# ============================================================

#: The element id a preview places the component under.
PREVIEW_INSTANCE_ID = "preview"


# ============================================================
# Router
# ============================================================

# The json-render catalog the chat agent composes from (rule://backend-agent).
# Uncached: a chat turn reads the catalog through the service, and an operator
# editing a template wants the next preview to be the edited one.
router = APIRouter(
    prefix="/component",
    tags=["component"],
    responses={404: {"description": "Not found"}},
)


@router.post("/", status_code=status.HTTP_201_CREATED)
async def create_component(
    data: ComponentCreateRequest,
    component_service: ComponentServiceDep,
    current_user: CurrentUserDep,
) -> ComponentReadResponse:
    _check_description(data.description)
    return to_read(await component_service.create_component(data, created_by=current_user.username))


@router.get("/")
async def list_components(
    component_service: ComponentServiceDep,
    current_user: CurrentUserDep,
    offset: OffsetQuery = 0,
    limit: LimitQuery = settings.items_per_user,
    code: TextFilterQuery = None,
    sort: ComponentSortQuery = None,
    order: OrderQuery = "asc",
) -> Page[ComponentReadResponse]:
    return Page(
        items=to_read_list(
            await component_service.list_components(offset, limit, code, sort, order)
        ),
        total=await component_service.count_components(code),
    )


@router.get("/{component_id}")
async def get_component(
    component_id: UUID, component_service: ComponentServiceDep, current_user: CurrentUserDep
) -> ComponentReadResponse:
    return to_read(await component_service.get_component(component_id))


@router.patch("/{component_id}")
async def update_component(
    component_id: UUID,
    data: ComponentUpdateRequest,
    component_service: ComponentServiceDep,
    current_user: CurrentUserDep,
) -> ComponentReadResponse:
    _check_description(data.description)
    return to_read(
        await component_service.update_component(
            component_id, data, updated_by=current_user.username
        )
    )


@router.delete("/{component_id}")
async def delete_component(
    component_id: UUID, component_service: ComponentServiceDep, current_user: CurrentUserDep
) -> dict[str, bool]:
    await component_service.delete_component(component_id)
    return {"ok": True}


@router.post("/{component_id}/preview")
async def preview_component(
    component_id: UUID,
    data: ComponentPreviewRequest,
    component_service: ComponentServiceDep,
    current_user: CurrentUserDep,
    tracer: TracerDep,
    span_flusher: SpanFlusherDep,
) -> ComponentPreviewResponse:
    """Expand the component with these props now - the exercise verb of the catalog entry.

    The same expansion a chat turn runs, traced the same way, so a preview
    lands in the component's uses log and a template that cannot expand fails
    here with the code the agent would meet. The span is flushed before the
    answer, refused or not, so the uses log the screen refetches next has it.
    """
    component = await component_service.get_component(component_id)
    try:
        return expand_component(tracer, component, data.props, PREVIEW_INSTANCE_ID)
    finally:
        await span_flusher.flush()


@router.get("/{component_id}/uses")
async def list_component_uses(
    component_id: UUID,
    component_service: ComponentServiceDep,
    current_user: CurrentUserDep,
    phoenix_spans: PhoenixSpansDep,
    offset: OffsetQuery = 0,
    limit: LimitQuery = settings.items_per_user,
) -> Page[ComponentUseResponse]:
    """Every expansion of the component, newest first, read from Phoenix."""
    await component_service.get_component(component_id)
    if phoenix_spans is None:
        raise TracingUnavailableError("unconfigured", "PHOENIX_BASE_URL is not set")
    spans = await phoenix_spans.list_spans(
        span_kind="CHAIN",
        name=EXPAND_SPAN_NAME,
        attributes={COMPONENT_ID_ATTRIBUTE: str(component_id)},
    )
    return Page(
        items=[ComponentUseResponse.from_span(span) for span in spans[offset : offset + limit]],
        total=len(spans),
    )


# ============================================================
# Functions
# ============================================================


def _check_description(description: str | None) -> None:
    """Refuse a description that names a data tool - it speaks of a kind instead.

    The model reads every description beside the generated list of each
    kind's tools; a name written here is a second list that goes stale.
    """
    for name in named_tools(description or "", DOMAIN.tools):
        raise ComponentError(
            f"names tool {name} - describe the tool kind whose rows it takes",
            COMPONENT_TOOL_NAMED_CODE,
        )

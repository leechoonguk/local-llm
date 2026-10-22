# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from typing import Any, cast
from uuid import UUID

from jsonschema import Draft202012Validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import (
    COMPONENT_PRIMITIVE_LOCKED_CODE,
    COMPONENT_PROPS_INVALID_CODE,
    COMPONENT_UNKNOWN_TYPE_CODE,
    ComponentError,
    NotFoundError,
)
from app.models.component import Component
from app.repositories.component import ComponentRepository
from app.schemas.component import (
    BINDING_KEY,
    PARAM_KEY,
    ComponentCreateInternal,
    ComponentCreateRequest,
    ComponentUpdateInternal,
    ComponentUpdateRequest,
)


# ============================================================
# Constants
# ============================================================

# What the frontend registry owns on a primitive: an operator's edit of these
# would describe a React component that does not exist.
PRIMITIVE_OWNED_FIELDS = frozenset({"props_schema", "slots", "spec"})

# The keys that make a template value a placeholder rather than a value: filled
# from the composite's props at expansion (`$param`) or read from the turn's
# state at render (`$state`). Neither can be checked where the template is saved.
PLACEHOLDER_KEYS = frozenset({PARAM_KEY, BINDING_KEY})


# ============================================================
# Classes
# ============================================================


class ComponentService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.component_repository = ComponentRepository(session)

    async def get_component(self, component_id: UUID) -> Component:
        component = await self.component_repository.get(component_id)
        if component is None:
            raise NotFoundError(component_id)
        return component

    async def count_components(self, code: str | None = None) -> int:
        return await self.component_repository.count(code)

    async def list_components(
        self,
        offset: int = 0,
        limit: int = 100,
        code: str | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[Component]:
        return await self.component_repository.list(offset, limit, code, sort, order)

    async def list_enabled_components(self) -> list[Component]:
        """The catalog the agent composes from: every enabled primitive and composite."""
        return await self.component_repository.list_enabled()

    async def create_component(self, data: ComponentCreateRequest, created_by: str) -> Component:
        internal = ComponentCreateInternal(**data.model_dump(), created_by=created_by)
        async with self.session.begin():
            if internal.spec is not None:
                await self._check_template(internal.spec)
            return await self.component_repository.create(internal)

    async def update_component(
        self, component_id: UUID, data: ComponentUpdateRequest, updated_by: str
    ) -> Component:
        """Apply the edit; a primitive's rendering contract is refused, a template re-checked."""
        internal = ComponentUpdateInternal(
            **data.model_dump(exclude_unset=True), updated_by=updated_by
        )
        async with self.session.begin():
            current = await self.component_repository.get(component_id)
            if current is None:
                raise NotFoundError(component_id)
            touched = PRIMITIVE_OWNED_FIELDS & internal.model_fields_set
            if current.kind == "PRIMITIVE" and touched:
                raise ComponentError(
                    f"{current.code} is a primitive; {sorted(touched)} belong to the registry",
                    COMPONENT_PRIMITIVE_LOCKED_CODE,
                )
            if internal.spec is not None:
                await self._check_template(internal.spec)
            # `current` was loaded in this transaction, so the row is there to update.
            return cast(Component, await self.component_repository.update(component_id, internal))

    async def delete_component(self, component_id: UUID) -> None:
        async with self.session.begin():
            if not await self.component_repository.delete(component_id):
                raise NotFoundError(component_id)

    async def _check_template(self, spec: dict[str, Any]) -> None:
        """Every element of a composite's template is an enabled primitive, given props it takes.

        A composite nesting a composite would need an expansion order and a
        cycle check; a type nothing renders would reach the browser as a blank.
        And an element's props are held to its primitive's schema here, where
        the template is written: checked only at expansion, a `Table` saved
        without its `columns` expanded into an element the component could not
        draw, every time the agent placed it. A prop filled by a placeholder is
        the one thing left open - its value exists only at expansion or render.
        """
        primitives = {
            component.code: component
            for component in await self.component_repository.list_enabled()
            if component.kind == "PRIMITIVE"
        }
        elements = spec["elements"]
        unknown = sorted({element["type"] for element in elements.values()} - set(primitives))
        if unknown:
            raise ComponentError(
                f"template types {unknown} are no enabled primitive",
                COMPONENT_UNKNOWN_TYPE_CODE,
            )
        for element_id, element in elements.items():
            problem = _props_problem(primitives[element["type"]], element.get("props") or {})
            if problem is not None:
                raise ComponentError(
                    f"template element {element_id} ({element['type']}): {problem}",
                    COMPONENT_PROPS_INVALID_CODE,
                )


# ============================================================
# Functions
# ============================================================


def _props_problem(primitive: Component, props: dict[str, Any]) -> str | None:
    """Why a template's literal props do not fit the primitive, or None when they do.

    Placeholder props are set aside before validating, and a `required` error
    about one of them is no error: the prop is there, it is just filled later.
    """
    open_props = {key for key, value in props.items() if _is_placeholder(value)}
    literal = {key: value for key, value in props.items() if key not in open_props}
    for error in sorted(Draft202012Validator(primitive.props_schema).iter_errors(literal), key=str):
        missing = error.validator == "required" and any(
            f"'{key}' is a required property" == error.message for key in open_props
        )
        if not missing:
            return error.message
    return None


def _is_placeholder(value: Any) -> bool:
    """Whether a value, or anything inside it, is filled at expansion or render."""
    if isinstance(value, dict):
        if PLACEHOLDER_KEYS & value.keys():
            return True
        return any(_is_placeholder(item) for item in value.values())
    if isinstance(value, list):
        return any(_is_placeholder(item) for item in value)
    return False

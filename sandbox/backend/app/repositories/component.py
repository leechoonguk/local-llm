# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.sorting import ordered
from app.models.component import Component
from app.schemas.component import ComponentCreateInternal, ComponentUpdateInternal


# ============================================================
# Classes
# ============================================================


class ComponentRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, component_id: UUID) -> Component | None:
        return await self.session.get(Component, component_id)

    async def list(
        self,
        offset: int = 0,
        limit: int = 100,
        code: str | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[Component]:
        query = ordered(
            _apply_filters(select(Component), code),
            Component,
            sort,
            order,
            Component.kind,
            Component.code,
            Component.id,
        )
        result = await self.session.execute(query.offset(offset).limit(limit))
        return list(result.scalars().all())

    async def count(self, code: str | None = None) -> int:
        """How many rows the unwindowed `list` would return, under the same filter."""
        query = _apply_filters(select(func.count()).select_from(Component), code)
        result = await self.session.execute(query)
        return result.scalar_one()

    async def list_enabled(self) -> list[Component]:
        """The whole catalog the agent may use - unpaged, because a prompt is all of it."""
        result = await self.session.execute(
            select(Component)
            .where(Component.enabled.is_(True))
            .order_by(Component.kind, Component.code)
        )
        return list(result.scalars().all())

    async def list_codes(self) -> list[str]:
        """Every code the catalog holds, enabled or not, in code order."""
        result = await self.session.execute(select(Component.code).order_by(Component.code))
        return list(result.scalars().all())

    async def create(self, data: ComponentCreateInternal) -> Component:
        component = Component(**data.model_dump())
        self.session.add(component)
        await self.session.flush()
        return component

    async def update(self, component_id: UUID, data: ComponentUpdateInternal) -> Component | None:
        component = await self.session.get(Component, component_id)
        if component is None:
            return None
        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(component, field, value)
        # Set before the flush: onupdate=func.now() evaluated lazily raises
        # MissingGreenlet, and a post-flush assignment costs a second UPDATE.
        component.updated_at = datetime.now(UTC)
        await self.session.flush()
        return component

    async def delete(self, component_id: UUID) -> bool:
        component = await self.session.get(Component, component_id)
        if component is None:
            return False
        await self.session.delete(component)
        return True


# ============================================================
# Functions
# ============================================================


def _apply_filters(query: Select[Any], code: str | None) -> Select[Any]:
    """Narrow a query to the rows whose code contains `code`."""
    if code is None:
        return query
    return query.where(Component.code.ilike(f"%{code}%"))

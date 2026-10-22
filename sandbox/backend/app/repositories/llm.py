# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import Select, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.sorting import ordered
from app.models.llm import Llm
from app.schemas.llm import LlmCreateInternal, LlmUpdateInternal


# ============================================================
# Classes
# ============================================================


class LlmRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, llm_id: UUID) -> Llm | None:
        return await self.session.get(Llm, llm_id)

    async def get_active(self) -> Llm | None:
        """The row the chat speaks to, or None when an operator has marked none."""
        result = await self.session.execute(select(Llm).where(Llm.active.is_(True)))
        return result.scalar_one_or_none()

    async def list(
        self,
        offset: int = 0,
        limit: int = 100,
        code: str | None = None,
        sort: str | None = None,
        order: str = "asc",
    ) -> list[Llm]:
        query = ordered(_apply_filters(select(Llm), code), Llm, sort, order, Llm.code, Llm.id)
        result = await self.session.execute(query.offset(offset).limit(limit))
        return list(result.scalars().all())

    async def count(self, code: str | None = None) -> int:
        """How many rows the unwindowed `list` would return, under the same filter."""
        query = _apply_filters(select(func.count()).select_from(Llm), code)
        result = await self.session.execute(query)
        return result.scalar_one()

    async def create(self, data: LlmCreateInternal) -> Llm:
        llm = Llm(**data.model_dump())
        self.session.add(llm)
        await self.session.flush()
        return llm

    async def update(self, llm_id: UUID, data: LlmUpdateInternal) -> Llm | None:
        llm = await self.session.get(Llm, llm_id)
        if llm is None:
            return None
        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(llm, field, value)
        # Set before the flush: onupdate=func.now() evaluated lazily raises
        # MissingGreenlet, and a post-flush assignment costs a second UPDATE.
        llm.updated_at = datetime.now(UTC)
        await self.session.flush()
        return llm

    async def update_inactive_except(self, llm_id: UUID, updated_by: str) -> None:
        """Clear `active` on every other row, so at most one model answers the chat.

        A Core UPDATE with its own version bump: the rows are not loaded, and a
        concurrent edit of one of them must still see its revision move.
        """
        await self.session.execute(
            update(Llm)
            .where(Llm.id != llm_id, Llm.active.is_(True))
            .values(
                active=False,
                updated_by=updated_by,
                updated_at=datetime.now(UTC),
                version=Llm.version + 1,
            )
        )

    async def delete(self, llm_id: UUID) -> bool:
        llm = await self.session.get(Llm, llm_id)
        if llm is None:
            return False
        await self.session.delete(llm)
        return True


# ============================================================
# Functions
# ============================================================


def _apply_filters(query: Select[Any], code: str | None) -> Select[Any]:
    """Narrow a query to the rows whose code contains `code`."""
    if code is None:
        return query
    return query.where(Llm.code.ilike(f"%{code}%"))

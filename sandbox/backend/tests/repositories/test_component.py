"""ComponentRepository tests — CRUD, the code filter, and the enabled catalog."""

from uuid import UUID

import pytest

from app.repositories.component import ComponentRepository
from app.schemas.component import ComponentCreateInternal, ComponentUpdateInternal


def _internal(code: str, *, enabled: bool = True) -> ComponentCreateInternal:
    return ComponentCreateInternal(
        code=code,
        kind="PRIMITIVE",
        description="d",
        props_schema={"type": "object"},
        enabled=enabled,
        created_by="tester",
    )


@pytest.mark.asyncio
async def test_component_repository_crud(factory) -> None:
    """The five operations in sequence, ending with a second delete."""
    async with factory() as session:
        repo = ComponentRepository(session)
        created = await repo.create(_internal("Text"))
        await session.commit()

        assert await repo.get(created.id) is not None
        assert len(await repo.list(code="Tex")) == 1
        assert await repo.count(code="Nope") == 0

        updated = await repo.update(
            created.id, ComponentUpdateInternal(description="x", updated_by="tester")
        )
        assert updated is not None and updated.description == "x"
        assert await repo.update(UUID(int=0), ComponentUpdateInternal(updated_by="t")) is None

        assert await repo.delete(created.id) is True
        await session.commit()
        assert await repo.delete(created.id) is False


@pytest.mark.asyncio
async def test_list_enabled_is_the_whole_catalog_without_the_disabled(factory) -> None:
    """Unpaged and filtered by `enabled`: a prompt offers all of it, and nothing switched off."""
    async with factory() as session:
        repo = ComponentRepository(session)
        await repo.create(_internal("B"))
        await repo.create(_internal("A"))
        await repo.create(_internal("Off", enabled=False))
        await session.commit()
        assert [c.code for c in await repo.list_enabled()] == ["A", "B"]

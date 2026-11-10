"""ComponentService tests — every public method (success + error)."""

from uuid import uuid4

import pytest

from app.core.exceptions import ComponentError, NotFoundError
from app.models.component import Component
from app.schemas.component import ComponentCreateRequest, ComponentUpdateRequest, to_read
from app.services.component import ComponentService


MISSING_UUID = uuid4()

SCHEMA = {"type": "object", "properties": {}}


async def _seed_primitive(factory, code: str, *, enabled: bool = True) -> Component:
    """A primitive the way its seed revision writes it - the service creates composites only."""
    row = Component(
        code=code, kind="PRIMITIVE", description="d", props_schema=SCHEMA, enabled=enabled
    )
    async with factory() as session:
        session.add(row)
        await session.commit()
    return row


def _composite(element_type: str) -> ComponentCreateRequest:
    return ComponentCreateRequest(
        code="Box",
        kind="COMPOSITE",
        description="d",
        props_schema=SCHEMA,
        spec={"root": "a", "elements": {"a": {"type": element_type}}},
    )


@pytest.mark.asyncio
async def test_component_service_crud(factory) -> None:
    """Each step runs in its own session, as a request would.

    The create leaves the optional fields to their defaults, the read goes
    through the response conversion, and the update must leave what it did
    not send as it was.
    """
    await _seed_primitive(factory, "Text")
    async with factory() as session:
        created = await ComponentService(session).create_component(_composite("Text"), "system")
        assert (created.enabled, created.slots) == (True, [])
    async with factory() as session:
        svc = ComponentService(session)
        assert to_read(await svc.get_component(created.id)).code == "Box"
        assert [c.code for c in await svc.list_components(sort="code")] == ["Box", "Text"]
        assert await svc.count_components() == 2
    async with factory() as session:
        updated = await ComponentService(session).update_component(
            created.id, ComponentUpdateRequest(description="본문"), "system"
        )
        assert (updated.description, updated.kind) == ("본문", "COMPOSITE")
        assert updated.updated_by == "system"
    async with factory() as session:
        await ComponentService(session).delete_component(created.id)
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await ComponentService(session).get_component(created.id)
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await ComponentService(session).update_component(
                MISSING_UUID, ComponentUpdateRequest(enabled=False), "system"
            )
    async with factory() as session:
        with pytest.raises(NotFoundError):
            await ComponentService(session).delete_component(MISSING_UUID)


@pytest.mark.asyncio
async def test_a_template_may_only_name_enabled_primitives(factory) -> None:
    """A disabled primitive is no building block: the agent could not be shown it.

    The catalog the agent reads (`list_enabled_components`) and the check a
    template passes are the same set, so a composite never expands into a type
    the prompt did not offer.
    """
    await _seed_primitive(factory, "Off", enabled=False)
    await _seed_primitive(factory, "On")
    async with factory() as session:
        with pytest.raises(ComponentError) as raised:
            await ComponentService(session).create_component(_composite("Off"), "s")
        assert raised.value.code == "component_unknown_type"
    async with factory() as session:
        box = await ComponentService(session).create_component(_composite("On"), "s")
    async with factory() as session:
        enabled = await ComponentService(session).list_enabled_components()
        assert [c.code for c in enabled] == ["Box", "On"]
    async with factory() as session:
        with pytest.raises(ComponentError):
            await ComponentService(session).update_component(
                box.id,
                ComponentUpdateRequest(spec={"root": "a", "elements": {"a": {"type": "Off"}}}),
                "s",
            )


@pytest.mark.asyncio
async def test_a_template_element_takes_only_props_its_primitive_accepts(factory) -> None:
    """A template is held to its primitives' schemas where it is saved, not where it is drawn.

    Checked only at expansion, a table saved without its columns expanded into
    an element the component could not draw, every time the agent placed it. A
    prop filled later - `$param` from the composite, `$state` from the turn - is
    the one thing left open, required or not.
    """
    table_schema = {
        "type": "object",
        "properties": {"columns": {"type": "array"}, "rows": {}, "empty": {"type": "string"}},
        "required": ["columns", "rows"],
        "additionalProperties": False,
    }
    async with factory() as session:
        session.add(
            Component(code="Table", kind="PRIMITIVE", description="d", props_schema=table_schema)
        )
        await session.commit()

    def composite(props: dict) -> ComponentCreateRequest:
        return ComponentCreateRequest(
            code="Records",
            kind="COMPOSITE",
            description="d",
            props_schema=SCHEMA,
            spec={"root": "t", "elements": {"t": {"type": "Table", "props": props}}},
        )

    for props in (
        {"rows": {"$state": "/r/data/items"}},
        {"columns": "제품명", "rows": {"$state": "/r/data/items"}},
        {"columns": [], "rows": [], "colour": "red"},
    ):
        async with factory() as session:
            with pytest.raises(ComponentError) as raised:
                await ComponentService(session).create_component(composite(props), "s")
            assert raised.value.code == "component_props_invalid"

    bound = {
        # A placeholder nested in a literal - a column whose label is a prop.
        "columns": [{"key": "product_name", "label": {"$param": "label"}}],
        "rows": {"$state": {"$param": "source", "append": "/data/items"}},
    }
    async with factory() as session:
        created = await ComponentService(session).create_component(composite(bound), "s")
    assert created.spec == {"root": "t", "elements": {"t": {"type": "Table", "props": bound}}}

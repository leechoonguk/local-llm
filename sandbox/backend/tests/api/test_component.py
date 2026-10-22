"""Component API: the standard CRUD cases, the catalog's own refusals, preview and the uses log."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.tracing import TracedSpan
from app.dependencies import core as deps_core
from app.models.component import Component


MISSING = "00000000-0000-0000-0000-000000000000"

TEXT_SCHEMA = {
    "type": "object",
    "properties": {"text": {"type": "string"}},
    "required": ["text"],
    "additionalProperties": False,
}


async def _seed_primitive(code: str = "Text") -> str:
    """A primitive the way its seed revision writes it - the API does not create primitives.

    `client` swaps the session factory the app resolves, so the row lands in the
    table the request reads.
    """
    row = Component(code=code, kind="PRIMITIVE", description="본문", props_schema=TEXT_SCHEMA)
    async with deps_core.async_session_factory() as session:
        session.add(row)
        await session.commit()
    return str(row.id)


def _composite(code: str = "Notice", *, element_type: str = "Text") -> dict[str, Any]:
    """A composite of one element whose text is the `message` prop."""
    return {
        "code": code,
        "kind": "COMPOSITE",
        "description": "알림",
        "props_schema": {
            "type": "object",
            "properties": {"message": {"type": "string"}},
            "required": ["message"],
        },
        "spec": {
            "root": "body",
            "elements": {"body": {"type": element_type, "props": {"text": {"$param": "message"}}}},
        },
    }


class _Spans:
    def __init__(self, spans: list[TracedSpan]) -> None:
        self.spans = spans
        self.asked: list[dict[str, Any]] = []

    async def list_spans(self, **kwargs: Any) -> list[TracedSpan]:
        self.asked.append(kwargs)
        return self.spans


@pytest.mark.asyncio
async def test_create_component(client: TestClient, auth_headers: dict[str, str]) -> None:
    """A 201 carries the id later calls address the row by."""
    await _seed_primitive()
    response = client.post("/api/v1/component/", json=_composite(), headers=auth_headers)
    assert response.status_code == 201
    assert response.json()["id"]
    assert response.json()["kind"] == "COMPOSITE"


@pytest.mark.asyncio
async def test_list_components(client: TestClient, auth_headers: dict[str, str]) -> None:
    """Two rows, and a `code` filter that narrows the page and the total together."""
    await _seed_primitive("Text")
    client.post("/api/v1/component/", json=_composite("Notice"), headers=auth_headers)
    response = client.get("/api/v1/component/?sort=code", headers=auth_headers)
    assert response.status_code == 200
    assert [row["code"] for row in response.json()["items"]] == ["Notice", "Text"]
    filtered = client.get("/api/v1/component/?code=Not", headers=auth_headers).json()
    assert filtered["total"] == 1


@pytest.mark.asyncio
async def test_get_component(client: TestClient, auth_headers: dict[str, str]) -> None:
    """The id from the create response resolves — the write really committed."""
    await _seed_primitive()
    created = client.post("/api/v1/component/", json=_composite(), headers=auth_headers).json()
    response = client.get(f"/api/v1/component/{created['id']}", headers=auth_headers)
    assert response.status_code == 200


def test_get_component_not_found(client: TestClient, auth_headers: dict[str, str]) -> None:
    """An unknown id answers 404, so the domain error reached the handler."""
    assert client.get(f"/api/v1/component/{MISSING}", headers=auth_headers).status_code == 404


@pytest.mark.asyncio
async def test_update_component(client: TestClient, auth_headers: dict[str, str]) -> None:
    """A partial payload changes only what it names - on a seeded primitive too."""
    primitive_id = await _seed_primitive()
    response = client.patch(
        f"/api/v1/component/{primitive_id}",
        json={"description": "한 단락", "enabled": False},
        headers=auth_headers,
    )
    assert response.status_code == 200
    assert response.json()["description"] == "한 단락"
    assert response.json()["enabled"] is False


def test_update_component_not_found(client: TestClient, auth_headers: dict[str, str]) -> None:
    """Writing to a missing row is 404 rather than an implicit create."""
    response = client.patch(
        f"/api/v1/component/{MISSING}", json={"enabled": False}, headers=auth_headers
    )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_delete_component(client: TestClient, auth_headers: dict[str, str]) -> None:
    """The follow-up read proves the row is gone, not just that 200 was sent."""
    await _seed_primitive()
    created = client.post("/api/v1/component/", json=_composite(), headers=auth_headers).json()
    response = client.delete(f"/api/v1/component/{created['id']}", headers=auth_headers)
    assert response.json() == {"ok": True}
    assert client.get(f"/api/v1/component/{created['id']}", headers=auth_headers).status_code == 404


def test_delete_component_not_found(client: TestClient, auth_headers: dict[str, str]) -> None:
    """Deleting twice answers 404 — the second call is not a silent success."""
    assert client.delete(f"/api/v1/component/{MISSING}", headers=auth_headers).status_code == 404


@pytest.mark.asyncio
async def test_create_component_missing_field_422(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """Missing fields, a no-object schema, a primitive, a template-less composite → 422.

    Each would reach the model as a component it cannot use or the browser as
    one it cannot draw, so the boundary refuses them. A primitive is refused
    outright: it is a React component, added with its file and a seed revision.
    """
    primitive_id = await _seed_primitive()
    post = lambda body: client.post("/api/v1/component/", json=body, headers=auth_headers)  # noqa: E731
    assert post({}).status_code == 422
    assert post({**_composite(), "props_schema": {"type": "array"}}).status_code == 422
    assert post({**_composite(), "props_schema": {"type": 3}}).status_code == 422
    # Valid in every other field, so the 422 is the kind's alone.
    assert post({**_composite(), "kind": "PRIMITIVE", "spec": None}).status_code == 422
    assert post({**_composite(), "spec": None}).status_code == 422
    assert post({**_composite(), "spec": {"root": "x", "elements": {}}}).status_code == 422
    broken = {"root": "a", "elements": {"a": {"props": {}}}}
    assert post({**_composite(), "spec": broken}).status_code == 422
    patch = lambda body: client.patch(  # noqa: E731
        f"/api/v1/component/{primitive_id}", json=body, headers=auth_headers
    )
    assert patch({"props_schema": {"type": "array"}}).status_code == 422
    assert patch({"spec": {"root": "x", "elements": {}}}).status_code == 422


@pytest.mark.asyncio
async def test_a_description_that_names_a_data_tool_is_refused(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A description speaks of a tool kind; the prompt lists each kind's tools.

    On create and on edit, and the row keeps the wording it had.
    """
    primitive_id = await _seed_primitive()
    named = {**_composite(), "description": "library_rank_titles 결과를 받는다"}
    created = client.post("/api/v1/component/", json=named, headers=auth_headers)
    assert (created.status_code, created.json()["code"]) == (422, "component_tool_named")
    url = f"/api/v1/component/{primitive_id}"
    named = {"description": "library_rank_holdings 로"}
    edited = client.patch(url, json=named, headers=auth_headers)
    assert (edited.status_code, edited.json()["code"]) == (422, "component_tool_named")
    kinds = client.patch(url, json={"description": "rank 툴 결과를 받는다"}, headers=auth_headers)
    assert kinds.status_code == 200


def test_component_unauthorized_401(client: TestClient) -> None:
    """No token → 401 (all endpoints require auth)."""
    assert client.get("/api/v1/component/").status_code == 401


@pytest.mark.asyncio
async def test_create_component_duplicate_code_409(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """`code` is the json-render type name; two rows under one name would be one type twice."""
    await _seed_primitive()
    client.post("/api/v1/component/", json=_composite(), headers=auth_headers)
    response = client.post("/api/v1/component/", json=_composite(), headers=auth_headers)
    assert response.status_code == 409
    # A composite may not take a primitive's name either: the registry key would be ambiguous.
    taken = client.post("/api/v1/component/", json=_composite("Text"), headers=auth_headers)
    assert taken.status_code == 409


@pytest.mark.asyncio
async def test_catalog_refuses_what_the_renderer_could_not_draw(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A template naming no enabled primitive, and a primitive's registry fields, are refused.

    Both with their own code, so the admin screen can say which fix is owed:
    add or enable the primitive, or leave the primitive's props to the registry.
    """
    unknown = client.post(
        "/api/v1/component/", json=_composite(element_type="Ghost"), headers=auth_headers
    )
    assert (unknown.status_code, unknown.json()["code"]) == (422, "component_unknown_type")

    primitive_id = await _seed_primitive()
    locked = client.patch(
        f"/api/v1/component/{primitive_id}",
        json={"props_schema": TEXT_SCHEMA},
        headers=auth_headers,
    )
    assert (locked.status_code, locked.json()["code"]) == (422, "component_primitive_locked")

    composite = client.post("/api/v1/component/", json=_composite(), headers=auth_headers).json()
    retyped = client.patch(
        f"/api/v1/component/{composite['id']}",
        json={"spec": {"root": "a", "elements": {"a": {"type": "Ghost"}}}},
        headers=auth_headers,
    )
    assert retyped.json()["code"] == "component_unknown_type"


@pytest.mark.asyncio
async def test_preview_expands_a_composite_into_primitives_only(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The browser is only ever sent primitives: the template, filled and scoped.

    Props that do not fit the component's schema are the agent's mistake and
    answer the same 422 code the chat would meet.
    """
    await _seed_primitive()
    composite = client.post("/api/v1/component/", json=_composite(), headers=auth_headers).json()
    url = f"/api/v1/component/{composite['id']}/preview"

    response = client.post(url, json={"props": {"message": "안녕"}}, headers=auth_headers)

    assert response.status_code == 200
    assert response.json() == {
        "root": "preview",
        "elements": {"preview": {"type": "Text", "props": {"text": "안녕"}, "children": []}},
    }
    refused = client.post(url, json={"props": {}}, headers=auth_headers)
    assert (refused.status_code, refused.json()["code"]) == (422, "component_props_invalid")
    missing = client.post(
        f"/api/v1/component/{MISSING}/preview", json={"props": {}}, headers=auth_headers
    )
    assert missing.status_code == 404


@pytest.mark.asyncio
async def test_list_component_uses_reads_its_expansions_from_phoenix(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The log is the component's own `component.expand` spans; no Phoenix is a 503."""
    primitive_id = await _seed_primitive()
    url = f"/api/v1/component/{primitive_id}/uses"
    app = cast(FastAPI, client.app)

    app.state.phoenix_spans = None
    assert client.get(url, headers=auth_headers).status_code == 503

    started = datetime(2026, 9, 26, 12, 0, tzinfo=UTC)
    span = TracedSpan(
        trace_id="t",
        span_id="s",
        name="component.expand",
        started_at=started,
        ended_at=started,
        status="OK",
        attributes={},
    )
    phoenix = _Spans([span])
    app.state.phoenix_spans = phoenix

    response = client.get(url, headers=auth_headers)

    assert response.json() == {
        "items": [
            {
                "id": "s",
                "trace_id": "t",
                "started_at": "2026-09-26T12:00:00Z",
                "duration_ms": 0,
                "status": "OK",
            }
        ],
        "total": 1,
    }
    assert phoenix.asked == [
        {
            "span_kind": "CHAIN",
            "name": "component.expand",
            "attributes": {"agent.component_id": primitive_id},
        }
    ]
    assert client.get(f"/api/v1/component/{MISSING}/uses", headers=auth_headers).status_code == 404

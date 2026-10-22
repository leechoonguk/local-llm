"""Agent API: the standard CRUD cases, the vocabulary refusals, the preview and the call log."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.tracing import TracedSpan
from app.dependencies import core as deps_core
from app.models.agent.prompt import AgentPrompt
from app.models.component import Component


MISSING = "00000000-0000-0000-0000-000000000000"

RULES = "너는 도서관 데이터 안내 에이전트다. search 툴로 서지를 찾는다."


class _Spans:
    """Stands in for Phoenix; answers with the spans it was given and records the filter."""

    def __init__(self, spans: list[TracedSpan]) -> None:
        self.spans = spans
        self.asked: list[dict[str, Any]] = []

    async def list_spans(self, **kwargs: Any) -> list[TracedSpan]:
        self.asked.append(kwargs)
        return self.spans


def _create(client: TestClient, auth_headers: dict[str, str], code: str = "CHAT") -> dict[str, Any]:
    body = {"code": code, "title": "짧은 답", "rules": RULES}
    response = client.post("/api/v1/agent/", json=body, headers=auth_headers)
    assert response.status_code == 201
    return response.json()


def test_create_agent(client: TestClient, auth_headers: dict[str, str]) -> None:
    """A 201 carries the id and the version later calls are stamped with; a draft by default."""
    created = _create(client, auth_headers)
    assert (created["code"], created["rules"], created["version"]) == ("CHAT", RULES, 1)
    assert created["active"] is False


def test_list_agents(client: TestClient, auth_headers: dict[str, str]) -> None:
    """Rows in code order, and a `code` filter that narrows the page and the total together."""
    _create(client, auth_headers, "REPORT")
    _create(client, auth_headers, "CHAT")
    listed = client.get("/api/v1/agent/?sort=code", headers=auth_headers).json()
    assert [row["code"] for row in listed["items"]] == ["CHAT", "REPORT"]
    filtered = client.get("/api/v1/agent/?code=REP", headers=auth_headers).json()
    assert (filtered["total"], filtered["items"][0]["code"]) == (1, "REPORT")


def test_get_agent(client: TestClient, auth_headers: dict[str, str]) -> None:
    """One row by id, its rules as saved."""
    created = _create(client, auth_headers)
    response = client.get(f"/api/v1/agent/{created['id']}", headers=auth_headers)
    assert (response.status_code, response.json()["rules"]) == (200, RULES)


def test_get_agent_not_found(client: TestClient, auth_headers: dict[str, str]) -> None:
    """A guessed id is a 404."""
    assert client.get(f"/api/v1/agent/{MISSING}", headers=auth_headers).status_code == 404


def test_update_agent(client: TestClient, auth_headers: dict[str, str]) -> None:
    """An edit raises the version - the number the next calls are stamped with."""
    created = _create(client, auth_headers)
    response = client.patch(
        f"/api/v1/agent/{created['id']}", json={"rules": "짧게 답한다."}, headers=auth_headers
    )
    assert response.status_code == 200
    assert (response.json()["rules"], response.json()["version"]) == ("짧게 답한다.", 2)
    assert response.json()["updated_by"] == "tester"


def test_update_agent_not_found(client: TestClient, auth_headers: dict[str, str]) -> None:
    """An edit of a row that is not there is a 404, not a create."""
    response = client.patch(f"/api/v1/agent/{MISSING}", json={"rules": "x"}, headers=auth_headers)
    assert response.status_code == 404


def test_update_agent_code_is_identity_422(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A wording belongs to the agent it was written for: `code` is not an editable field."""
    created = _create(client, auth_headers)
    response = client.patch(
        f"/api/v1/agent/{created['id']}", json={"code": "REPORT"}, headers=auth_headers
    )
    assert response.status_code == 422


def test_delete_agent(client: TestClient, auth_headers: dict[str, str]) -> None:
    """Deleted, the row is gone - and its agent answers 503 until it has rules again."""
    created = _create(client, auth_headers)
    assert client.delete(f"/api/v1/agent/{created['id']}", headers=auth_headers).json() == {
        "ok": True
    }
    assert client.get(f"/api/v1/agent/{created['id']}", headers=auth_headers).status_code == 404


def test_delete_agent_not_found(client: TestClient, auth_headers: dict[str, str]) -> None:
    """A second delete finds nothing."""
    assert client.delete(f"/api/v1/agent/{MISSING}", headers=auth_headers).status_code == 404


def test_create_agent_missing_field_422(client: TestClient, auth_headers: dict[str, str]) -> None:
    """No rules, an empty rule or title, or an unknown agent are refused at the boundary."""
    for body in (
        {"code": "CHAT", "title": "t"},
        {"code": "CHAT", "title": "t", "rules": ""},
        {"code": "CHAT", "title": "", "rules": "r"},
        {"code": "X", "title": "t", "rules": "r"},
    ):
        assert client.post("/api/v1/agent/", json=body, headers=auth_headers).status_code == 422


def test_agent_unauthorized_401(client: TestClient) -> None:
    """The rules steer every answer; no token, no read or write."""
    assert client.get("/api/v1/agent/").status_code == 401
    body = {"code": "CHAT", "title": "t", "rules": "r"}
    assert client.post("/api/v1/agent/", json=body).status_code == 401


def test_activating_a_wording_replaces_the_agents_current_one(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """One active wording per agent: activating the draft clears the one before it."""
    first = _create(client, auth_headers)
    second = _create(client, auth_headers)
    client.patch(f"/api/v1/agent/{first['id']}", json={"active": True}, headers=auth_headers)
    client.patch(f"/api/v1/agent/{second['id']}", json={"active": True}, headers=auth_headers)
    rows = client.get("/api/v1/agent/", headers=auth_headers).json()["items"]
    assert {row["id"]: row["active"] for row in rows} == {first["id"]: False, second["id"]: True}


def test_rules_that_name_what_nothing_declares_are_refused_on_every_write(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A create, an edit and a preview check the same vocabulary, and the row is left as it was."""
    created = _create(client, auth_headers)
    unknown = {"code": "REPORT", "title": "t", "rules": "library_search_everything 을 부른다"}
    refused = client.post("/api/v1/agent/", json=unknown, headers=auth_headers)
    assert (refused.status_code, refused.json()["code"]) == (422, "agent_prompt_unknown_tool")

    url = f"/api/v1/agent/{created['id']}"
    path = {"rules": '목록은 {"$state":"/<ref>/rows"}'}
    edited = client.patch(url, json=path, headers=auth_headers)
    assert (edited.status_code, edited.json()["code"]) == (422, "agent_prompt_state_path")
    chart = {"rules": 'xKey 는 "nothing"'}
    previewed = client.post(f"{url}/preview", json=chart, headers=auth_headers)
    assert (previewed.status_code, previewed.json()["code"]) == (422, "agent_prompt_chart_key")
    assert client.get(url, headers=auth_headers).json()["version"] == 1


@pytest.mark.asyncio
async def test_activating_an_older_wording_holds_it_to_todays_tools(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A wording saved before a tool rename or the kinds rule is checked when it becomes live.

    The save-time check never saw today's declarations; activation is when
    the agent starts being told it, so that is where it is held to them.
    """
    async with deps_core.async_session_factory() as session:
        older = AgentPrompt(code="CHAT", title="옛 규칙", rules="library_search_titles 로 찾는다")
        session.add(older)
        await session.commit()
        older_id = older.id

    refused = client.patch(f"/api/v1/agent/{older_id}", json={"active": True}, headers=auth_headers)
    assert (refused.status_code, refused.json()["code"]) == (422, "agent_prompt_tool_named")
    assert client.get(f"/api/v1/agent/{older_id}", headers=auth_headers).json()["active"] is False


@pytest.mark.asyncio
async def test_a_rule_naming_a_catalog_component_is_refused(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """How a component is used is its row's description; a rule repeating it is refused.

    Read off the catalog as stored, so a component seeded tomorrow is covered
    without a list in code.
    """
    async with deps_core.async_session_factory() as session:
        session.add(
            Component(
                code="Progress",
                kind="PRIMITIVE",
                description="비율 막대",
                props_schema={"type": "object", "properties": {}},
                slots=[],
            )
        )
        await session.commit()

    named = {"code": "CHAT", "title": "t", "rules": "비율은 Progress 로 그린다"}
    refused = client.post("/api/v1/agent/", json=named, headers=auth_headers)
    assert (refused.status_code, refused.json()["code"]) == (422, "agent_prompt_component_named")
    kind = {"code": "CHAT", "title": "t", "rules": "비율은 전체 대비 막대로 그린다"}
    assert client.post("/api/v1/agent/", json=kind, headers=auth_headers).status_code == 201


def test_preview_shows_the_prompt_the_agent_is_given(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The active AGENT rules, then the saved rules or a draft, then what the code appends.

    Nothing is saved. A preview with no active AGENT row is the 503 a turn
    would meet: the agent cannot be asked without its common half.
    """
    created = _create(client, auth_headers)
    url = f"/api/v1/agent/{created['id']}/preview"
    assert client.post(url, json={}, headers=auth_headers).status_code == 503
    common = {"code": "AGENT", "title": "t", "rules": "공통 규칙", "active": True}
    assert client.post("/api/v1/agent/", json=common, headers=auth_headers).status_code == 201

    saved = client.post(url, json={}, headers=auth_headers).json()["system_prompt"]
    draft = client.post(url, json={"rules": "초안 규칙"}, headers=auth_headers).json()

    assert saved.startswith(f"공통 규칙\n\n{RULES}") and "## 오늘" in saved
    assert draft["system_prompt"].startswith("공통 규칙\n\n초안 규칙")
    after = client.get(f"/api/v1/agent/{created['id']}", headers=auth_headers).json()
    assert (after["rules"], after["version"]) == (RULES, 1)
    missing = client.post(f"/api/v1/agent/{MISSING}/preview", json={}, headers=auth_headers)
    assert missing.status_code == 404


def test_list_agent_calls_reads_the_rows_spans_from_phoenix(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The log is the model calls stamped with the row, each with the version it ran with.

    Asked by `metadata.agent_prompt_id`, so another agent's calls never appear
    here; without Phoenix the log is a 503 the screen can word.
    """
    created = _create(client, auth_headers)
    url = f"/api/v1/agent/{created['id']}/calls"
    app = cast(FastAPI, client.app)

    app.state.phoenix_spans = None
    assert client.get(url, headers=auth_headers).status_code == 503

    started = datetime(2026, 9, 27, 12, 0, tzinfo=UTC)
    spans = [
        TracedSpan(
            trace_id=f"t{index}",
            span_id=f"s{index}",
            name="ChatGoogleGenerativeAI",
            started_at=started,
            ended_at=started.replace(second=1),
            status="OK",
            attributes={
                "metadata.agent_prompt_version": index + 1,
                "llm.token_count.prompt": 10,
                "llm.token_count.completion": 3,
            },
        )
        for index in range(2)
    ] + [
        # A span stamped before the version was: the row still answers, with no number.
        TracedSpan(
            trace_id="t9",
            span_id="s9",
            name="ChatGoogleGenerativeAI",
            started_at=started,
            ended_at=started,
            status="ERROR",
            attributes={},
        )
    ]
    phoenix = _Spans(spans)
    app.state.phoenix_spans = phoenix

    page = client.get(f"{url}?offset=1&limit=2", headers=auth_headers).json()

    assert page["total"] == 3
    assert [(item["id"], item["version"], item["status"]) for item in page["items"]] == [
        ("s1", 2, "OK"),
        ("s9", None, "ERROR"),
    ]
    assert page["items"][0]["duration_ms"] == 1000
    assert phoenix.asked == [
        {"span_kind": "LLM", "attributes": {"metadata.agent_prompt_id": created["id"]}}
    ]
    assert client.get(f"/api/v1/agent/{MISSING}/calls", headers=auth_headers).status_code == 404

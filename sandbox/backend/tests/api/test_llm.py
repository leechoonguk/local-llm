"""LLM API: the standard CRUD cases, the one-active rule, the connection test and the call log."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, cast

from fastapi import FastAPI
from fastapi.testclient import TestClient
from langchain_google_genai._common import GoogleGenerativeAIError

from app.core.llm import LlmConnection
from app.core.tracing import TracedSpan
from tests.agent.scripted import Reply, ScriptedModel


MISSING = "00000000-0000-0000-0000-000000000000"

#: The slug of the model `_body` registers; an `OPENAI_COMPATIBLE` code is `<server>-<slug>`.
QWEN = "qwen3-6-35b-a3b-5bit"


def _body(**overrides: Any) -> dict[str, Any]:
    """A registrable model; `code` is the unique field, so each test names its own."""
    return {
        "code": f"omlx-{QWEN}",
        "base_url": "http://127.0.0.1:9090/v1",
        "model": "Qwen3.6-35B-A3B-5bit",
        "thinking_mode": "OFF",
        **overrides,
    }


def _claude(**overrides: Any) -> dict[str, Any]:
    """A hosted model: its code is its model id, and it needs a key to be switched on."""
    return {
        "code": "claude-sonnet-5-5",
        "provider": "ANTHROPIC",
        "base_url": "https://api.anthropic.com",
        "model": "claude-sonnet-5-5",
        **overrides,
    }


class _Models:
    """Stands in for the lifespan's cache and records the connection it was asked for."""

    def __init__(self, *, down: bool = False) -> None:
        self.down = down
        self.asked: list[LlmConnection] = []

    def model(self, connection: LlmConnection) -> ScriptedModel:
        self.asked.append(connection)
        error = GoogleGenerativeAIError("down") if self.down else None
        return ScriptedModel(replies=[Reply(["po", "ng"], error=error)])


class _Spans:
    """Stands in for Phoenix; answers with the spans it was given and records the filter."""

    def __init__(self, spans: list[TracedSpan]) -> None:
        self.spans = spans
        self.asked: list[dict[str, Any]] = []

    async def list_spans(self, **kwargs: Any) -> list[TracedSpan]:
        self.asked.append(kwargs)
        return self.spans


def _rows_by_code(client: TestClient, auth_headers: dict[str, str]) -> dict[str, Any]:
    items = client.get("/api/v1/llm/", headers=auth_headers).json()["items"]
    return {row["code"]: row for row in items}


def _app(client: TestClient) -> FastAPI:
    return cast(FastAPI, client.app)


def test_create_llm(client: TestClient, auth_headers: dict[str, str]) -> None:
    """A 201 carries the id, and a token sent in is reported as set - never echoed."""
    response = client.post("/api/v1/llm/", json=_body(api_token="sk-secret"), headers=auth_headers)
    assert response.status_code == 201
    body = response.json()
    assert body["id"]
    assert body["api_token_set"] is True
    assert "api_token" not in body
    assert "sk-secret" not in response.text


def test_list_llms(client: TestClient, auth_headers: dict[str, str]) -> None:
    """Two rows, so a query that returns only the first still fails."""
    client.post("/api/v1/llm/", json=_body(code=f"first-{QWEN}"), headers=auth_headers)
    client.post("/api/v1/llm/", json=_body(code=f"second-{QWEN}"), headers=auth_headers)
    response = client.get("/api/v1/llm/?sort=code&order=desc", headers=auth_headers)
    assert response.status_code == 200
    assert [row["code"] for row in response.json()["items"]] == [f"second-{QWEN}", f"first-{QWEN}"]
    assert response.json()["total"] == 2
    filtered = client.get("/api/v1/llm/?code=second", headers=auth_headers).json()
    assert [row["code"] for row in filtered["items"]] == [f"second-{QWEN}"]
    assert filtered["total"] == 1


def test_get_llm(client: TestClient, auth_headers: dict[str, str]) -> None:
    """The id from the create response resolves — the write really committed."""
    created = client.post("/api/v1/llm/", json=_body(), headers=auth_headers).json()
    response = client.get(f"/api/v1/llm/{created['id']}", headers=auth_headers)
    assert response.status_code == 200
    assert response.json()["api_token_set"] is False


def test_get_llm_not_found(client: TestClient, auth_headers: dict[str, str]) -> None:
    """An unknown id answers 404, so the domain error reached the handler."""
    assert client.get(f"/api/v1/llm/{MISSING}", headers=auth_headers).status_code == 404


def test_update_llm(client: TestClient, auth_headers: dict[str, str]) -> None:
    """A partial payload changes only what it names; `api_token: null` clears the token."""
    created = client.post("/api/v1/llm/", json=_body(api_token="sk-1"), headers=auth_headers).json()
    response = client.patch(
        f"/api/v1/llm/{created['id']}", json={"timeout_ms": 1000}, headers=auth_headers
    )
    assert response.status_code == 200
    assert response.json()["timeout_ms"] == 1000
    assert response.json()["api_token_set"] is True
    cleared = client.patch(
        f"/api/v1/llm/{created['id']}", json={"api_token": None}, headers=auth_headers
    )
    assert cleared.json()["api_token_set"] is False


def test_reasoning_effort_and_max_output_tokens_round_trip(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """Unset reads back as the model's default; a set value is stored, replaced and cleared."""
    created = client.post("/api/v1/llm/", json=_body(), headers=auth_headers).json()
    assert (created["reasoning_effort"], created["max_output_tokens"]) == ("DEFAULT", None)
    url = f"/api/v1/llm/{created['id']}"
    set_ = client.patch(
        url, json={"reasoning_effort": "HIGH", "max_output_tokens": 4096}, headers=auth_headers
    )
    assert (set_.json()["reasoning_effort"], set_.json()["max_output_tokens"]) == ("HIGH", 4096)
    stored = client.get(url, headers=auth_headers).json()
    assert (stored["reasoning_effort"], stored["max_output_tokens"]) == ("HIGH", 4096)
    cleared = client.patch(url, json={"max_output_tokens": None}, headers=auth_headers)
    cleared = cleared.json()
    assert (cleared["reasoning_effort"], cleared["max_output_tokens"]) == ("HIGH", None)


def test_create_llm_takes_reasoning_effort_and_max_output_tokens(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A row created with both settings reads them back as sent."""
    response = client.post(
        "/api/v1/llm/",
        json=_body(reasoning_effort="LOW", max_output_tokens=2048),
        headers=auth_headers,
    )
    assert response.status_code == 201
    body = response.json()
    assert (body["reasoning_effort"], body["max_output_tokens"]) == ("LOW", 2048)


def test_llm_refuses_a_reasoning_effort_or_output_cap_out_of_range(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The vocabulary is closed and the cap is 1..128000, on create and on update."""
    created = client.post("/api/v1/llm/", json=_body(), headers=auth_headers).json()
    url = f"/api/v1/llm/{created['id']}"
    for bad in (
        {"max_output_tokens": 0},
        {"max_output_tokens": 128_001},
        {"reasoning_effort": "EXTREME"},
    ):
        assert client.patch(url, json=bad, headers=auth_headers).status_code == 422, bad
        other = _body(code=f"other-{QWEN}", **bad)
        post = client.post("/api/v1/llm/", json=other, headers=auth_headers)
        assert post.status_code == 422, bad


def test_update_llm_not_found(client: TestClient, auth_headers: dict[str, str]) -> None:
    """Writing to a missing row is 404 rather than an implicit create."""
    response = client.patch(
        f"/api/v1/llm/{MISSING}", json={"timeout_ms": 1000}, headers=auth_headers
    )
    assert response.status_code == 404


def test_update_llm_refuses_identity_fields(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The code is derived from the model, so another model is another row, never an edit."""
    created = client.post("/api/v1/llm/", json=_body(), headers=auth_headers).json()
    for identity in ({"model": "other"}, {"provider": "GEMINI"}, {"code": "x"}):
        response = client.patch(f"/api/v1/llm/{created['id']}", json=identity, headers=auth_headers)
        assert response.status_code == 422, identity
    stored = client.get(f"/api/v1/llm/{created['id']}", headers=auth_headers).json()
    assert (stored["model"], stored["version"]) == ("Qwen3.6-35B-A3B-5bit", created["version"])


def test_create_llm_refuses_a_code_not_derived_from_the_model(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A hosted code is the model id's slug; a self-served one is `<server>-<slug>`.

    Measured: `claude-sonnet` named Sonnet 4.6 beside `claude-sonnet-5-5`, and an
    operator switched on the one without the key.
    """
    refused = [
        _claude(code="claude-sonnet"),
        _claude(code="anthropic-claude-sonnet-5-5"),
        _body(code="omlx-qwen"),
        _body(code=QWEN),
    ]
    for body in refused:
        response = client.post("/api/v1/llm/", json=body, headers=auth_headers)
        assert response.status_code == 422, body["code"]
        assert response.json()["code"] == "llm_code_not_derived"
    accepted = [
        _claude(api_token="sk-1"),
        _claude(
            code="gemini-3-1-flash-lite",
            provider="GEMINI",
            base_url="https://generativelanguage.googleapis.com",
            model="gemini-3.1-flash-lite",
        ),
        _body(code=f"vllm-{QWEN}"),
    ]
    for body in accepted:
        assert client.post("/api/v1/llm/", json=body, headers=auth_headers).status_code == 201
    assert sorted(_rows_by_code(client, auth_headers)) == [
        "claude-sonnet-5-5",
        "gemini-3-1-flash-lite",
        f"vllm-{QWEN}",
    ]


def test_a_hosted_model_is_never_active_without_its_token(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """Switching on, creating on, or clearing the key of an active hosted row is refused whole.

    A self-served row may run keyless (oMLX takes none), so the rule is the
    vendor's, not every row's.
    """
    born_on = client.post("/api/v1/llm/", json=_claude(active=True), headers=auth_headers)
    assert born_on.status_code == 422
    assert born_on.json()["code"] == "llm_token_required"
    assert _rows_by_code(client, auth_headers) == {}

    keyless = client.post("/api/v1/llm/", json=_claude(), headers=auth_headers).json()
    switched = client.patch(
        f"/api/v1/llm/{keyless['id']}", json={"active": True}, headers=auth_headers
    )
    assert switched.status_code == 422
    assert _rows_by_code(client, auth_headers)["claude-sonnet-5-5"]["active"] is False

    keyed = client.patch(
        f"/api/v1/llm/{keyless['id']}",
        json={"active": True, "api_token": "sk-1"},
        headers=auth_headers,
    )
    assert keyed.status_code == 200 and keyed.json()["active"] is True
    cleared = client.patch(
        f"/api/v1/llm/{keyless['id']}", json={"api_token": None}, headers=auth_headers
    )
    assert cleared.status_code == 422
    assert _rows_by_code(client, auth_headers)["claude-sonnet-5-5"]["api_token_set"] is True

    self_served = client.post("/api/v1/llm/", json=_body(active=True), headers=auth_headers)
    assert self_served.status_code == 201


def test_delete_llm(client: TestClient, auth_headers: dict[str, str]) -> None:
    """The follow-up read proves the row is gone, not just that 200 was sent."""
    created = client.post("/api/v1/llm/", json=_body(), headers=auth_headers).json()
    response = client.delete(f"/api/v1/llm/{created['id']}", headers=auth_headers)
    assert response.status_code == 200
    assert response.json() == {"ok": True}
    assert client.get(f"/api/v1/llm/{created['id']}", headers=auth_headers).status_code == 404


def test_delete_llm_not_found(client: TestClient, auth_headers: dict[str, str]) -> None:
    """Deleting twice answers 404 — the second call is not a silent success."""
    assert client.delete(f"/api/v1/llm/{MISSING}", headers=auth_headers).status_code == 404


def test_create_llm_missing_field_422(client: TestClient, auth_headers: dict[str, str]) -> None:
    """Missing required fields → 422; a base URL that is no http(s) URL is refused too."""
    assert client.post("/api/v1/llm/", json={}, headers=auth_headers).status_code == 422
    not_a_url = client.post("/api/v1/llm/", json=_body(base_url="ftp://x"), headers=auth_headers)
    assert not_a_url.status_code == 422


def test_llm_unauthorized_401(client: TestClient) -> None:
    """No token → 401 (all endpoints require auth)."""
    assert client.get("/api/v1/llm/").status_code == 401


def test_create_llm_duplicate_code_409(client: TestClient, auth_headers: dict[str, str]) -> None:
    """`code` is the row's identity; a second row under it is a conflict, not a twin."""
    client.post("/api/v1/llm/", json=_body(), headers=auth_headers)
    response = client.post("/api/v1/llm/", json=_body(), headers=auth_headers)
    assert response.status_code == 409


def test_marking_a_model_active_clears_every_other(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The chat speaks to one model; two active rows would leave which one to chance.

    Covered on both writes: a create that arrives active, and an update that
    switches the chat to another row.
    """
    first = client.post(
        "/api/v1/llm/", json=_body(code=f"first-{QWEN}", active=True), headers=auth_headers
    )
    second = client.post(
        "/api/v1/llm/", json=_body(code=f"second-{QWEN}", active=True), headers=auth_headers
    )
    rows = _rows_by_code(client, auth_headers)
    assert rows[f"first-{QWEN}"]["active"] is False and rows[f"second-{QWEN}"]["active"] is True
    assert rows[f"first-{QWEN}"]["version"] == first.json()["version"] + 1

    client.patch(f"/api/v1/llm/{first.json()['id']}", json={"active": True}, headers=auth_headers)
    rows = _rows_by_code(client, auth_headers)
    assert rows[f"first-{QWEN}"]["active"] is True and rows[f"second-{QWEN}"]["active"] is False
    assert second.status_code == 201


def test_test_llm_asks_the_rows_model_through_the_shared_cache(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The exercise verb uses the row as stored - token, timeout, thinking switch included.

    It goes through the same model cache the chat uses, so a test proves
    the path a real turn will take, and an unreachable model is the same 503
    the chat would answer.
    """
    created = client.post(
        "/api/v1/llm/", json=_body(api_token="sk-1", timeout_ms=5000), headers=auth_headers
    ).json()
    models = _Models()
    _app(client).state.llm_models = models

    response = client.post(
        f"/api/v1/llm/{created['id']}/test", json={"message": "ping"}, headers=auth_headers
    )

    assert response.status_code == 200
    assert response.json()["text"] == "pong"
    assert response.json()["duration_ms"] >= 0
    assert models.asked[0] == LlmConnection(
        llm_id=created["id"],
        version=created["version"],
        provider="OPENAI_COMPATIBLE",
        base_url="http://127.0.0.1:9090/v1",
        model="Qwen3.6-35B-A3B-5bit",
        api_token="sk-1",
        timeout_ms=5000,
        enable_thinking=False,
        reasoning_effort=None,
        max_output_tokens=None,
    )

    _app(client).state.llm_models = _Models(down=True)
    down = client.post(
        f"/api/v1/llm/{created['id']}/test", json={"message": "ping"}, headers=auth_headers
    )
    assert down.status_code == 503
    assert down.json()["code"] == "service_unavailable"
    missing = client.post(
        f"/api/v1/llm/{MISSING}/test", json={"message": "p"}, headers=auth_headers
    )
    assert missing.status_code == 404

    keyless = client.post("/api/v1/llm/", json=_claude(), headers=auth_headers).json()
    unkeyed = client.post(
        f"/api/v1/llm/{keyless['id']}/test", json={"message": "ping"}, headers=auth_headers
    )
    assert unkeyed.status_code == 503
    assert unkeyed.json()["code"] == "service_unavailable"


def test_list_llm_calls_reads_the_rows_spans_from_phoenix(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The log is the row's own LLM spans, windowed, with no table behind it.

    Asked by `metadata.llm_id`, so another model's calls never appear here;
    without Phoenix the log is a 503 the screen can word, not an empty list
    that reads as "never called".
    """
    created = client.post("/api/v1/llm/", json=_body(), headers=auth_headers).json()
    url = f"/api/v1/llm/{created['id']}/calls"

    _app(client).state.phoenix_spans = None
    assert client.get(url, headers=auth_headers).status_code == 503

    started = datetime(2026, 9, 26, 12, 0, tzinfo=UTC)
    spans = [
        TracedSpan(
            trace_id=f"t{index}",
            span_id=f"s{index}",
            name="ChatCompletion",
            started_at=started,
            ended_at=started.replace(second=2),
            status="OK",
            attributes={"llm.token_count.prompt": 10, "llm.token_count.completion": 3},
        )
        for index in range(3)
    ]
    phoenix = _Spans(spans)
    _app(client).state.phoenix_spans = phoenix

    response = client.get(f"{url}?offset=1&limit=1", headers=auth_headers)

    assert response.status_code == 200
    assert response.json()["total"] == 3
    assert response.json()["items"] == [
        {
            "id": "s1",
            "trace_id": "t1",
            "started_at": "2026-09-26T12:00:00Z",
            "duration_ms": 2000,
            "status": "OK",
            "prompt_token_count": 10,
            "completion_token_count": 3,
        }
    ]
    assert phoenix.asked == [{"span_kind": "LLM", "attributes": {"metadata.llm_id": created["id"]}}]
    assert client.get(f"/api/v1/llm/{MISSING}/calls", headers=auth_headers).status_code == 404

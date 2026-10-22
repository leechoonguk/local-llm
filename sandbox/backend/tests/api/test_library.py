"""Library API tests — the read-only surface over the derived title table.

The rows come from the nightly derive job, never from a request, so the API
here is a window onto a table another process owns: paging, filtering,
sorting, one row with its namesakes. The chat (`/library/chat*`) is the one
writer here, and what it writes is its own rows: a turn, a report, a
conversation - driven by a scripted model, never a network.
"""

import asyncio
import io
import json
import threading
import time
from typing import Any, cast
from uuid import uuid4

import openpyxl
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from langchain_google_genai._common import GoogleGenerativeAIError

from app.agent.reads.export import XLSX_MEDIA_TYPE
from app.dependencies import core as deps_core
from app.models.component import Component
from app.models.library.title import LibraryTitle
from app.services.agent.conversation import AgentConversationService
from tests.agent.rows import title_row
from tests.agent.scripted import SAID_TITLE, Reply, ScriptedModel, said


async def _seed(*rows: object) -> None:
    """Rows the way the derive job leaves them - written into the client's own database."""
    async with deps_core.async_session_factory() as session:
        session.add_all(rows)
        await session.commit()


def _title(isbn: str, title: str, **columns: object) -> LibraryTitle:
    columns.setdefault("subject_code", "813")
    columns.setdefault("language_code", "kor")
    return LibraryTitle(isbn=isbn, title=title, **columns)


@pytest.mark.asyncio
async def test_list_titles_filters_and_sorts_and_the_total_agrees(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A fragment on the title, a whole value on the subject, a server-side sort."""
    await _seed(
        _title("9788900000031", "Practical Gardening", subject_code="525", language_code="eng"),
        _title("9788900000017", "바다의 지도", latest_loan_count=9),
        _title("9788900000024", "별을 세는 밤", latest_loan_count=5),
    )

    page = client.get("/api/v1/library/title/", params={"limit": 20}, headers=auth_headers)
    assert page.status_code == 200
    assert page.json()["total"] == 3
    assert [t["isbn"] for t in page.json()["items"]] == [
        "9788900000017",
        "9788900000024",
        "9788900000031",
    ]
    novels = client.get(
        "/api/v1/library/title/",
        params={"subject_code": "813", "title": "지도"},
        headers=auth_headers,
    )
    assert [t["title"] for t in novels.json()["items"]] == ["바다의 지도"]
    assert novels.json()["total"] == 1
    ranked = client.get(
        "/api/v1/library/title/",
        params={"subject_code": "813", "sort": "latest_loan_count", "order": "desc"},
        headers=auth_headers,
    )
    assert [t["latest_loan_count"] for t in ranked.json()["items"]] == [9, 5]
    refused = client.get("/api/v1/library/title/", params={"sort": "id"}, headers=auth_headers)
    assert refused.status_code == 422
    assert client.get("/api/v1/library/title/").status_code == 401


@pytest.mark.asyncio
async def test_title_facets_and_detail_with_its_namesakes(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The facets are the rows' own values; the detail lists the author's other editions."""
    await _seed(
        _title("1", "바다의 지도", author="한서윤"),
        _title("2", "별을 세는 밤", author="한서윤"),
        _title("3", "Practical Gardening", subject_code="525", language_code="eng"),
    )

    facets = client.get("/api/v1/library/title/facets", headers=auth_headers)
    assert facets.status_code == 200
    assert facets.json() == {"subject_code": ["525", "813"], "language_code": ["eng", "kor"]}

    rows = client.get("/api/v1/library/title/", headers=auth_headers).json()["items"]
    by_isbn = {row["isbn"]: row for row in rows}
    detail = client.get(f"/api/v1/library/title/{by_isbn['1']['id']}", headers=auth_headers)
    assert detail.status_code == 200
    assert [t["isbn"] for t in detail.json()["same_author"]] == ["2"]
    lonely = client.get(f"/api/v1/library/title/{by_isbn['3']['id']}", headers=auth_headers)
    assert lonely.json()["same_author"] == []
    missing = client.get(f"/api/v1/library/title/{uuid4()}", headers=auth_headers)
    assert missing.status_code == 404


@pytest.mark.asyncio
async def test_a_tables_whole_result_downloads_as_an_excel_workbook(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """Every row of the request a bound page stands on, in the page's order, as a workbook.

    The body is the page's `/state/<ref>/query`; the file is named in Korean
    for its rows, headed by the glossary's words, and a comma in a value stays
    in its cell. A request naming no list tool, or arguments the tool refuses,
    is a 422 before the first byte, and the file is the reader's to ask for
    only when signed in.
    """
    await _seed(
        *(title_row(f"978890000000{index}", title=f"역사 산책 {index}") for index in range(5)),
        title_row("9788900000099", title="역사, 그리고 사람"),
    )
    url = "/api/v1/library/chat/exports"
    asked = {"tool": "library_search_titles", "arguments": {"title": "역사"}}

    response = client.post(url, json=asked, headers=auth_headers)

    assert response.status_code == 200
    assert response.headers["content-type"] == XLSX_MEDIA_TYPE
    disposition = response.headers["content-disposition"]
    assert 'filename="library_search_titles.xlsx"' in disposition
    assert "filename*=UTF-8''" in disposition
    sheet = openpyxl.load_workbook(io.BytesIO(response.content), read_only=True)["데이터"]
    [header, *rows] = list(sheet.iter_rows(values_only=True))
    assert header[:3] == ("ISBN-13", "제목", "저자")
    params = {"title": "역사", "limit": 100}
    page = client.get("/api/v1/library/title/", params=params, headers=auth_headers).json()
    assert [row[0] for row in rows] == [item["isbn"] for item in page["items"]]
    assert len(rows) == page["total"] == 6
    assert "역사, 그리고 사람" in [row[1] for row in rows]

    facets = {"tool": "library_list_title_facets", "arguments": {}}
    refused = {"tool": "library_search_titles", "arguments": {"language_code": ["x" * 300]}}
    assert [
        client.post(url, json=body, headers=auth_headers).json()["code"]
        for body in (facets, refused)
    ] == ["query_export_tool_unknown", "query_export_arguments_invalid"]
    assert client.post(url, json=asked).status_code == 401


def _asked(message: Any) -> str:
    """A turn's question: the last text block of its one message (context, then question)."""
    return cast(list[dict[str, str]], message.content)[-1]["text"]


def _events(
    client: TestClient, auth_headers: dict[str, str], message: str, conversation_id: str = "c1"
) -> list[tuple[str, Any]]:
    """The (event, data) pairs one chat turn streams."""
    with client.stream(
        "POST",
        "/api/v1/library/chat",
        json={"conversation_id": conversation_id, "message": message},
        headers=auth_headers,
    ) as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        lines = [line for line in response.iter_lines() if line != ""]
    return _parsed(lines)


def _parsed(lines: list[str]) -> list[tuple[str, Any]]:
    """SSE frames as (event, data) pairs."""
    events: list[tuple[str, Any]] = []
    for line in lines:
        if line.startswith("event: "):
            events.append((line.removeprefix("event: "), None))
        elif line.startswith("data: "):
            events[-1] = (events[-1][0], json.loads(line.removeprefix("data: ")))
    return events


class _Models:
    """Stands in for the lifespan's model cache: every row answers with one scripted model."""

    def __init__(self, model: ScriptedModel) -> None:
        self.chat = model

    def model(self, connection: object) -> ScriptedModel:
        return self.chat


def _activate_model(client: TestClient, auth_headers: dict[str, str]) -> None:
    body = {"code": "test-m", "base_url": "http://llm.test/v1", "model": "m", "active": True}
    assert client.post("/api/v1/llm/", json=body, headers=auth_headers).status_code == 201


async def _write_rules(client: TestClient, auth_headers: dict[str, str]) -> None:
    """The two prompt rows a turn reads, and the primitives every answer is wrapped in.

    `Heading` and `Divider` are the server's own elements around a screen: the
    answer's title and the rule above its footnote.
    """
    for code, rules in (("AGENT", "공통 규칙"), ("CHAT", "채팅 규칙")):
        body = {"code": code, "title": "t", "rules": rules, "active": True}
        assert client.post("/api/v1/agent/", json=body, headers=auth_headers).status_code == 201
    text = {"type": "object", "properties": {"text": {"type": "string"}, "tone": {}}}
    stack = {"type": "object", "properties": {"direction": {}}}
    heading = {"type": "object", "properties": {"text": {"type": "string"}, "level": {}}}
    await _seed(
        Component(code="Text", kind="PRIMITIVE", description="본문", props_schema=text, slots=[]),
        Component(
            code="Stack",
            kind="PRIMITIVE",
            description="묶음",
            props_schema=stack,
            slots=["default"],
        ),
        Component(
            code="Heading", kind="PRIMITIVE", description="제목", props_schema=heading, slots=[]
        ),
        Component(
            code="Divider",
            kind="PRIMITIVE",
            description="구분선",
            props_schema={"type": "object"},
            slots=[],
        ),
    )


@pytest.mark.asyncio
async def test_chat_streams_patches_then_one_end_with_the_screens_words(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A tool's state and the screen arrive as `patch`, and one `end` closes with the words.

    The `end` repeats the screen's words alone - the transcript's text -
    and words the model wrote outside `show_screen` are not the answer. A
    list result carries no span and no note, so no footnote joins them.
    """
    _activate_model(client, auth_headers)
    await _write_rules(client, auth_headers)
    app = cast(FastAPI, client.app)
    business = {"continues": False, "entity": "title"}
    read = Reply(pieces=["생각 중"], calls=[("query_entity", business)])
    answer = Reply(calls=[("show_screen", said("안내드립니다."))])
    app.state.llm_models = _Models(ScriptedModel(replies=[read, answer]))

    events = _events(client, auth_headers, "안녕")

    # The read's call ends with a `step` before its page lands - the reader's
    # progress line between patches; the accepted screen needs none.
    assert [name for name, _ in events] == ["turn", "step", *["patch"] * 6, "end"]
    assert isinstance(events[0][1]["turn_key"], str)
    assert events[1][1] == {"phase": "reading"}
    assert [data["path"] for _, data in events[2:-1]] == [
        "/state/r1",
        "/root",
        "/elements/t",
        "/elements/_title",
        "/elements/_turn",
        "/root",
    ]
    # The words read as the screen does: the server's title, then the model's sentence.
    assert events[-1][1] == {"text": f"{SAID_TITLE}\n안내드립니다."}


@pytest.mark.asyncio
async def test_chat_files_each_turn_and_gives_the_next_one_its_thread(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A reload finds the conversation: listed by its first question, every turn in order.

    The agent's memory is the conversation's thread: the second turn is sent
    the first turn's messages - its question, its answer's call and what that
    call was told - before its own question. Deleting the conversation
    deletes the thread: the same id asked again starts with no memory.
    """
    _activate_model(client, auth_headers)
    await _write_rules(client, auth_headers)
    model = ScriptedModel(
        replies=[
            Reply(calls=[("show_screen", said("첫 답\n"))]),
            Reply(calls=[("show_screen", said("둘째 답\n"))]),
            Reply(calls=[("show_screen", said("새 답\n"))]),
        ]
    )
    cast(FastAPI, client.app).state.llm_models = _Models(model)

    _events(client, auth_headers, "첫 질문")
    _events(client, auth_headers, "둘째 질문")

    listed = client.get("/api/v1/library/chat/conversations", headers=auth_headers).json()
    first = listed["items"][0]["conversation"]
    assert (listed["total"], first["title"]) == (1, "첫 질문")
    assert first["conversation_id"] == "c1"
    history = client.get(
        f"/api/v1/library/chat/conversations/{first['id']}", headers=auth_headers
    ).json()
    assert [(m["role"], m["text"]) for m in history["messages"]] == [
        ("user", "첫 질문"),
        ("assistant", f"{SAID_TITLE}\n첫 답\n"),
        ("user", "둘째 질문"),
        ("assistant", f"{SAID_TITLE}\n둘째 답\n"),
    ]
    replayed = model.seen[1][1:]
    assert [m.type for m in replayed] == ["human", "ai", "tool", "human"]
    # A turn's one message is its context block, then its question.
    assert (_asked(replayed[0]), _asked(replayed[-1])) == (
        "첫 질문",
        "둘째 질문",
    )
    assert json.loads(replayed[2].text)["tool"] == "show_screen"
    sorted_by_title = client.get(
        "/api/v1/library/chat/conversations?sort=title&order=desc", headers=auth_headers
    )
    assert sorted_by_title.status_code == 200
    missing = client.get(f"/api/v1/library/chat/conversations/{uuid4()}", headers=auth_headers)
    assert missing.status_code == 404
    key = first["conversation_id"]
    by_key = client.get(
        f"/api/v1/library/chat/conversations/by-key/{key}", headers=auth_headers
    ).json()
    assert by_key["conversation"]["id"] == first["id"]
    assert by_key["activity"]["running_turn_key"] is None
    unknown = client.get(f"/api/v1/library/chat/conversations/by-key/{key}9", headers=auth_headers)
    assert unknown.status_code == 404
    assert client.get("/api/v1/library/chat/conversations").status_code == 401

    url = f"/api/v1/library/chat/conversations/{first['id']}"
    assert client.delete(url, headers=auth_headers).json() == {"ok": True}
    assert client.get(url, headers=auth_headers).status_code == 404
    assert client.delete(url, headers=auth_headers).status_code == 404

    _events(client, auth_headers, "새 질문")
    assert [(m.type, _asked(m)) for m in model.seen[2][1:]] == [("human", "새 질문")]


@pytest.mark.asyncio
async def test_chat_under_another_readers_conversation_is_refused(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A conversation id someone else started is not theirs to continue - nor to read."""
    async with deps_core.async_session_factory() as session:
        await AgentConversationService(session).create_exchange("c1", "someone", "q", "a")

    events = _events(client, auth_headers, "끼어들기")

    assert events == [("error", {"code": "not_found"})]


@pytest.mark.asyncio
async def test_chat_hands_a_long_analysis_to_a_report_run_and_names_it(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """`run` carries the queued run's id; the report is followed there, not in this stream."""
    _activate_model(client, auth_headers)
    await _write_rules(client, auth_headers)
    app = cast(FastAPI, client.app)
    ask = {
        "question": "역사 분야 3년치 대출 추이 보고서",
        "subject": {"entity": "title", "where": ["subject_code=911"]},
    }
    app.state.llm_models = _Models(
        ScriptedModel(
            replies=[
                Reply(calls=[("request_report", ask)]),
                Reply(calls=[("show_screen", said("보고서를 시작했습니다.\n"))]),
            ]
        )
    )

    events = _events(client, auth_headers, "보고서로 정리해줘")

    assert [name for name, _ in events] == ["turn", "step", "run", *["patch"] * 5, "end"]
    url = f"/api/v1/library/chat/reports/{events[2][1]['agent_run_id']}"
    report = client.get(url, headers=auth_headers).json()
    assert (report["run"]["status"], report["run"]["question"]) == ("QUEUED", ask["question"])
    assert report["steps"] == []

    refused = client.patch(url, json={"status": "RUNNING"}, headers=auth_headers)
    assert (refused.status_code, refused.json()["code"]) == (409, "agent_run_status_invalid")
    stopped = client.patch(url, json={"status": "STOPPED"}, headers=auth_headers)
    assert stopped.json()["run"]["status"] == "STOPPED"
    assert stopped.json()["run"]["stopped_by"] == "tester"


@pytest.mark.asyncio
async def test_chat_report_a_guessed_id_is_not_found(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """An unknown report is a 404 on read and on stop, and both need a login."""
    url = f"/api/v1/library/chat/reports/{uuid4()}"
    assert client.get(url, headers=auth_headers).status_code == 404
    assert client.patch(url, json={"status": "STOPPED"}, headers=auth_headers).status_code == 404
    assert client.get(url).status_code == 401


@pytest.mark.asyncio
async def test_chat_refuses_a_turn_with_nothing_in_it(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """An empty message or a missing conversation is a 422, and the stream is never opened."""
    post = lambda body: client.post("/api/v1/library/chat", json=body, headers=auth_headers)  # noqa: E731
    assert post({"conversation_id": "c1", "message": ""}).status_code == 422
    assert post({"message": "역사"}).status_code == 422
    assert post({"conversation_id": "no spaces", "message": "역사"}).status_code == 422
    unauthorized = client.post(
        "/api/v1/library/chat", json={"conversation_id": "c", "message": "역사"}
    )
    assert unauthorized.status_code == 401


@pytest.mark.asyncio
async def test_chat_says_a_failure_inside_the_stream(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """No active model, no chat rules, or a model that fails mid-answer, is an `error` event.

    By then the 200 status line is long gone, so a stream that simply stopped
    would read as a lost network and the screen would keep half an answer as
    if it were the whole one.
    """
    unconfigured = _events(client, auth_headers, "역사")
    assert unconfigured == [("error", {"code": "service_unavailable"})]
    listed = client.get("/api/v1/library/chat/conversations", headers=auth_headers).json()
    first = listed["items"][0]["conversation"]
    history = client.get(
        f"/api/v1/library/chat/conversations/{first['id']}", headers=auth_headers
    ).json()
    assert history["messages"][1]["error_code"] == "service_unavailable", "a failure is filed too"
    _activate_model(client, auth_headers)
    unwritten = _events(client, auth_headers, "역사")
    assert unwritten == [("error", {"code": "service_unavailable"})]

    read = Reply(calls=[("query_entity", {"continues": False, "entity": "title"})])
    down = ScriptedModel(replies=[read, Reply(error=GoogleGenerativeAIError("model down"))])
    await _write_rules(client, auth_headers)
    cast(FastAPI, client.app).state.llm_models = _Models(down)

    failed = _events(client, auth_headers, "역사")
    assert [name for name, _ in failed] == ["turn", "step", "patch", "error"]

    # A turn whose answer tool took nothing is no answer: its own code, filed as such.
    business = {"continues": False, "entity": "title"}
    unanswered = ScriptedModel(replies=[Reply(calls=[("query_entity", business)])])
    cast(FastAPI, client.app).state.llm_models = _Models(unanswered)
    missing = _events(client, auth_headers, "역사")
    assert missing[-1] == ("error", {"code": "agent_answer_missing"})
    listed = client.get("/api/v1/library/chat/conversations", headers=auth_headers).json()
    first = listed["items"][0]["conversation"]
    filed = client.get(
        f"/api/v1/library/chat/conversations/{first['id']}", headers=auth_headers
    ).json()
    assert filed["messages"][-1]["error_code"] == "agent_answer_missing"


@pytest.mark.asyncio
async def test_chat_turn_is_taken_up_again_by_its_id(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A running turn's id replays every event so far; an ended or unknown id is `not_found`.

    A reloaded tab has only the id the history said was running; the events it
    missed must come first, or the bubble it rebuilds is missing its screen.
    The turn event says how long the turn has run, which the reloaded tab
    counts on from. A turn that ended was filed before it ended: following it
    again drew its question and answer twice under the transcript that held
    them (measured), so it is `not_found` and the transcript is the record.
    """
    _activate_model(client, auth_headers)
    await _write_rules(client, auth_headers)
    app = cast(FastAPI, client.app)
    gate = threading.Event()

    async def wait_for_gate() -> None:
        await asyncio.to_thread(gate.wait)

    held = Reply(hook=wait_for_gate, calls=[("show_screen", said("다시 봅니다."))])
    app.state.llm_models = _Models(ScriptedModel(replies=[held]))
    events: list[tuple[str, Any]] = []
    asker = threading.Thread(target=lambda: events.extend(_events(client, auth_headers, "안녕")))
    asker.start()
    turn_runner = app.state.turn_runner
    deadline = time.monotonic() + 10
    while not turn_runner.running("tester"):
        assert asker.is_alive() and time.monotonic() < deadline, "the held turn never started"
        time.sleep(0.01)
    turn_key = turn_runner.running("tester")["c1"].turn_id
    time.sleep(0.05)
    replayed: list[tuple[str, Any]] = []
    follower = threading.Thread(
        target=lambda: replayed.extend(_followed(client, auth_headers, turn_key))
    )
    follower.start()
    time.sleep(0.2)
    gate.set()
    asker.join()
    follower.join()

    replayed_ms = replayed[0][1]["duration_ms"]
    assert replayed[0] == ("turn", {"turn_key": turn_key, "duration_ms": replayed_ms})
    assert replayed[0][1]["duration_ms"] >= 50
    assert events[0][1]["duration_ms"] < 50
    assert replayed[1:] == events[1:]
    assert _followed(client, auth_headers, turn_key) == [("error", {"code": "not_found"})]
    assert _followed(client, auth_headers, str(uuid4())) == [("error", {"code": "not_found"})]
    assert client.get(f"/api/v1/library/chat/turns/{uuid4()}").status_code == 401


@pytest.mark.asyncio
async def test_chat_turn_stopped_by_its_id_files_its_question_as_stopped(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """A stop ends the turn on a stopped `error`, its question filed with a stopped answer.

    The conversation is a row from its first question: while the turn runs the
    list carries it with the turn's id and question - what a reloaded tab
    takes up - though nothing is filed yet. A second turn on the same
    conversation is refused while the first runs. Measured before: a stopped
    first turn left its row empty, and a reload drew no question.
    """
    _activate_model(client, auth_headers)
    await _write_rules(client, auth_headers)
    app = cast(FastAPI, client.app)
    gate = threading.Event()

    async def wait_for_gate() -> None:
        await asyncio.to_thread(gate.wait)

    first = Reply(calls=[("show_screen", said("첫 답"))])
    held = Reply(hook=wait_for_gate, calls=[("show_screen", said("둘"))])
    app.state.llm_models = _Models(ScriptedModel(replies=[first, held]))
    _events(client, auth_headers, "첫 질문")
    missing = client.delete(f"/api/v1/library/chat/turns/{uuid4()}", headers=auth_headers)
    assert missing.status_code == 404

    streamed: list[tuple[str, Any]] = []
    reader = threading.Thread(
        target=lambda: streamed.extend(_events(client, auth_headers, "멈출 질문", "c2"))
    )
    reader.start()
    turn_runner = app.state.turn_runner
    deadline = time.monotonic() + 10
    while not turn_runner.running("tester"):
        assert reader.is_alive() and time.monotonic() < deadline, "the held turn never started"
        time.sleep(0.01)
    turn_key = turn_runner.running("tester")["c2"].turn_id

    listed = client.get("/api/v1/library/chat/conversations", headers=auth_headers).json()
    rows = {row["conversation"]["conversation_id"]: row for row in listed["items"]}
    assert (listed["total"], rows["c2"]["conversation"]["title"]) == (2, "멈출 질문")
    activity = rows["c2"]["activity"]
    assert (activity["running_turn_key"], activity["running_question"]) == (turn_key, "멈출 질문")
    assert activity["started_at"] is not None
    # The turn starting moved its conversation to the top, before anything was filed.
    assert [row["conversation"]["conversation_id"] for row in listed["items"]] == ["c2", "c1"]
    assert rows["c1"]["activity"]["running_turn_key"] is None
    refused = _events(client, auth_headers, "또 질문", "c2")
    assert refused == [("error", {"code": "agent_turn_running"})]
    stopped = client.delete(f"/api/v1/library/chat/turns/{turn_key}", headers=auth_headers)
    assert stopped.json() == {"ok": True}
    gate.set()
    reader.join()

    assert streamed[1:] == [("error", {"code": "agent_turn_stopped"})]
    assert client.delete(f"/api/v1/library/chat/turns/{turn_key}", headers=auth_headers).json() == {
        "ok": True
    }, "an ended turn still held is stopped as a no-op"
    listed = client.get("/api/v1/library/chat/conversations", headers=auth_headers).json()
    rows = {row["conversation"]["conversation_id"]: row for row in listed["items"]}
    assert rows["c2"]["activity"]["running_turn_key"] is None
    history = client.get(
        f"/api/v1/library/chat/conversations/{rows['c2']['conversation']['id']}",
        headers=auth_headers,
    ).json()
    filed = [(m["role"], m["text"], m["error_code"]) for m in history["messages"]]
    assert filed == [("user", "멈출 질문", None), ("assistant", "", "agent_turn_stopped")]


@pytest.mark.asyncio
async def test_chat_conversation_activity_follows_its_reports(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    """The list and the history say what moves: a report at work, and when the last thing ended.

    `settled_at` is the conversation's own write until a report ends after it -
    then the report's ending, so a dot drawn off it moves when the report does.
    """
    _activate_model(client, auth_headers)
    await _write_rules(client, auth_headers)
    app = cast(FastAPI, client.app)
    ask = {"question": "보고서", "subject": {"entity": "title", "where": ["title~역사"]}}
    app.state.llm_models = _Models(
        ScriptedModel(
            replies=[
                Reply(calls=[("show_screen", said("답"))]),
                Reply(calls=[("request_report", ask)]),
                Reply(calls=[("show_screen", said("보고서를 시작했습니다."))]),
            ]
        )
    )
    _events(client, auth_headers, "질문")
    row = client.get("/api/v1/library/chat/conversations", headers=auth_headers).json()["items"][0]
    assert row["activity"] == {
        "running_turn_key": None,
        "running_question": None,
        "started_at": None,
        "report_running": False,
        "settled_at": row["conversation"]["updated_at"],
    }

    events = _events(client, auth_headers, "보고서로")
    (run,) = [data for name, data in events if name == "run"]
    run_url = f"/api/v1/library/chat/reports/{run['agent_run_id']}"
    row = client.get("/api/v1/library/chat/conversations", headers=auth_headers).json()["items"][0]
    assert row["activity"]["report_running"] is True

    stop = client.patch(run_url, json={"status": "STOPPED"}, headers=auth_headers)
    assert stop.status_code == 200
    stopped = client.get(run_url, headers=auth_headers).json()
    row = client.get("/api/v1/library/chat/conversations", headers=auth_headers).json()["items"][0]
    assert row["activity"]["report_running"] is False
    assert row["activity"]["settled_at"] == stopped["run"]["finished_at"]
    assert row["activity"]["settled_at"] > row["conversation"]["updated_at"]


def _followed(
    client: TestClient, auth_headers: dict[str, str], turn_key: str
) -> list[tuple[str, Any]]:
    """The (event, data) pairs a turn's subscription replays."""
    with client.stream("GET", f"/api/v1/library/chat/turns/{turn_key}", headers=auth_headers) as r:
        assert r.status_code == 200
        lines = [line for line in r.iter_lines() if line != ""]
    return _parsed(lines)

# ============================================================
# Imports
# ============================================================

# No `from __future__ import annotations` here, on purpose: FastAPI reads the
# stream's event models and the dependencies off the evaluated annotations.

from collections.abc import AsyncIterable, AsyncIterator
from urllib.parse import quote
from uuid import UUID, uuid4

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from fastapi.sse import EventSourceResponse, ServerSentEvent

from app.agent.memory.state import chat_thread
from app.agent.memory.transcript import file_exchange, open_conversation
from app.agent.reads.executor import Executor, TurnContext
from app.agent.reads.export import XLSX_MEDIA_TYPE, Reader, exported
from app.agent.registry import DOMAIN
from app.agent.roles.chat import ReportRequested, TurnSettled, TurnStep, run_turn
from app.agent.roles.llm import chat_model
from app.agent.roles.prompt import AGENT_PROMPT
from app.agent.roles.turns import LiveTurn, TurnFailed
from app.core.exceptions import (
    NOT_FOUND_CODE,
    SERVICE_UNAVAILABLE_CODE,
    ConflictError,
    NotFoundError,
    ServiceUnavailableError,
)
from app.core.settings import settings
from app.dependencies.auth import CurrentUserDep, TokenDep
from app.dependencies.core import (
    AgentApiDep,
    AgentCheckpointerDep,
    AgentRunnerDep,
    DisconnectedDep,
    LlmModelsDep,
    SessionFactoryDep,
    ToolStoreDep,
    TracerDep,
    TurnRunnerDep,
)
from app.dependencies.entity import EntityQueriesDep
from app.dependencies.query import (
    AgentChatConversationSortQuery,
    ExactFilterQuery,
    LibraryTitleSortQuery,
    LimitQuery,
    OffsetQuery,
    OrderQuery,
    TextFilterQuery,
)
from app.dependencies.services import (
    AgentConversationServiceDep,
    AgentPromptServiceDep,
    AgentRunServiceDep,
    ComponentServiceDep,
    LibraryTitleServiceDep,
    LlmServiceDep,
)
from app.schemas.agent.chat import (
    AgentChatActivity,
    AgentChatAskRequest,
    AgentChatConversationRow,
    AgentChatEndEvent,
    AgentChatErrorEvent,
    AgentChatExportRequest,
    AgentChatHistoryReadResponse,
    AgentChatPatchEvent,
    AgentChatReportReadResponse,
    AgentChatRunEvent,
    AgentChatStepEvent,
    AgentChatTurnEvent,
)
from app.schemas.agent.conversation import to_read as to_conversation_read
from app.schemas.agent.conversation import to_read_list as to_conversation_read_list
from app.schemas.agent.message import to_read_list as to_message_read_list
from app.schemas.agent.run import AgentRunUpdateRequest
from app.schemas.agent.run import to_read as to_run_read
from app.schemas.agent.step import to_read_list as to_step_read_list
from app.schemas.library import title as title_schema
from app.schemas.library.title import (
    LibraryTitleDetailReadResponse,
    LibraryTitleFacets,
    LibraryTitleFilter,
    LibraryTitleReadResponse,
)
from app.schemas.page import Page


# ============================================================
# Constants
# ============================================================

#: The `agent_prompt` row a chat turn runs with.
CHAT_PROMPT = "CHAT"


# ============================================================
# Router
# ============================================================

# Read-only over the library's rows, on purpose. Every `library_*` table the API
# serves is derived - the derive job rebuilds it whole off the ledgers every
# night (rule://backend-ledger) - so a row written by hand here would be gone by
# morning. The ledgers themselves have no route at all. The writes below are the
# chat's own rows (`agent_*`): a turn, a stopped report, a forgotten
# conversation - never a library row.
router = APIRouter(
    prefix="/library",
    tags=["library"],
    responses={404: {"description": "Not found"}},
)


@router.get("/title/")
async def list_titles(
    library_title_service: LibraryTitleServiceDep,
    current_user: CurrentUserDep,
    offset: OffsetQuery = 0,
    limit: LimitQuery = settings.items_per_user,
    title: TextFilterQuery = None,
    author: TextFilterQuery = None,
    publisher: TextFilterQuery = None,
    isbn: TextFilterQuery = None,
    subject_code: ExactFilterQuery = None,
    language_code: ExactFilterQuery = None,
    sort: LibraryTitleSortQuery = None,
    order: OrderQuery = "asc",
) -> Page[LibraryTitleReadResponse]:
    filters = LibraryTitleFilter(
        title=title,
        author=author,
        publisher=publisher,
        isbn=isbn,
        subject_code=subject_code,
        language_code=language_code,
    )
    return Page(
        items=title_schema.to_read_list(
            await library_title_service.list_titles(offset, limit, filters, sort, order)
        ),
        total=await library_title_service.count_titles(filters),
    )


@router.get("/title/facets")
async def list_title_facets(
    library_title_service: LibraryTitleServiceDep, current_user: CurrentUserDep
) -> LibraryTitleFacets:
    """The values the subject and language selects offer - the table's own, read now."""
    return await library_title_service.list_title_facets()


@router.get("/title/{library_title_id}")
async def get_title(
    library_title_id: UUID,
    library_title_service: LibraryTitleServiceDep,
    current_user: CurrentUserDep,
) -> LibraryTitleDetailReadResponse:
    """The title with the other editions under its author - candidates, never one person."""
    title = await library_title_service.get_title(library_title_id)
    return LibraryTitleDetailReadResponse(
        **title_schema.to_read(title).model_dump(),
        same_author=title_schema.to_read_list(await library_title_service.list_same_author(title)),
    )


@router.post("/chat", response_class=EventSourceResponse)
async def ask_chat(
    data: AgentChatAskRequest,
    llm_service: LlmServiceDep,
    component_service: ComponentServiceDep,
    agent_prompt_service: AgentPromptServiceDep,
    agent_conversation_service: AgentConversationServiceDep,
    current_user: CurrentUserDep,
    token: TokenDep,
    llm_models: LlmModelsDep,
    agent_runner: AgentRunnerDep,
    turn_runner: TurnRunnerDep,
    agent_checkpointer: AgentCheckpointerDep,
    tool_store: ToolStoreDep,
    session_factory: SessionFactoryDep,
    agent_api: AgentApiDep,
    tracer: TracerDep,
) -> AsyncIterable[ServerSentEvent]:
    """One agent turn, streamed: `turn` (its id), `patch` json-render lines and `step`, then `end`.

    A long analysis is not answered in the turn: the agent files it as a
    background report and the stream says `run` with the run's id.

    POST rather than GET because the question is a body, and because the
    browser's own `EventSource` cannot carry a bearer token: the client reads
    the stream through the same authenticated transport as every other call
    (`lib/api/client.ts`).

    The model is the active `llm` row, the rules the `CHAT` `agent_prompt` row
    and the catalog the enabled `component` rows, all read per turn, so an edit
    in the admin screens is what the next message uses (rule://backend-agent).

    A failure mid-answer is an `error` event, not a dropped connection: the
    status line is long gone by then, so a stream that simply stops is
    indistinguishable from a lost network, and the screen would show half an
    answer as if it were the whole one.

    Every turn that ended - answered or failed - is filed in the reader's
    conversation (`agent_conversation` / `agent_message`), the transcript the
    screen reopens. What the model remembers of the conversation is the
    checkpointer's thread, keyed by the reader and the conversation id, so a
    guessed id opens a thread of its own. The turn runs on `TurnRunner` past
    this stream: a closed tab loses the subscription, not the turn, which files
    itself when it ends; `GET /library/chat/turns/{turn_key}` takes it up again and
    `DELETE` stops it (files the question, its answer stopped). A conversation
    already answering refuses a second turn (`agent_turn_running`).
    """
    context = TurnContext(
        user_id=str(current_user.id),
        conversation_id=data.conversation_id,
        turn_id=str(uuid4()),
        token=token,
    )
    executor = Executor(DOMAIN.tools, tool_store, agent_api, tracer, context)
    try:
        # A conversation id another reader started is refused before the turn
        # runs: the turn could not be filed under it.
        await agent_conversation_service.get_conversation_by_conversation_id(
            data.conversation_id, current_user.username
        )
        llm = await llm_service.get_active_llm()
        agent_prompt = await agent_prompt_service.get_active_prompt(AGENT_PROMPT)
        prompt = await agent_prompt_service.get_active_prompt(CHAT_PROMPT)
        catalog = await component_service.list_enabled_components()
    except (ServiceUnavailableError, NotFoundError) as exc:
        code = NOT_FOUND_CODE if isinstance(exc, NotFoundError) else SERVICE_UNAVAILABLE_CODE
        if isinstance(exc, ServiceUnavailableError):
            await file_exchange(
                session_factory,
                conversation_id=data.conversation_id,
                actor=current_user.username,
                question=data.message,
                reply="",
                error_code=code,
            )
        yield ServerSentEvent(data=AgentChatErrorEvent(code=code), event="error")
        return
    stream = run_turn(
        model=chat_model(llm_models, llm),
        llm_id=str(llm.id),
        executor=executor,
        agent_prompt=agent_prompt,
        prompt=prompt,
        catalog=catalog,
        tracer=tracer,
        message=data.message,
        checkpointer=agent_checkpointer,
        runner=agent_runner,
        actor=current_user.username,
    )
    # The conversation is a row from its first question: the turn runs past
    # this request, and a reload must find it listed with the turn beside it.
    # Before `begin`, so the turn's own filing never races the opening.
    await open_conversation(
        session_factory,
        conversation_id=data.conversation_id,
        actor=current_user.username,
        question=data.message,
    )
    try:
        live = turn_runner.begin(
            turn_id=context.turn_id,
            conversation_id=data.conversation_id,
            owner=current_user.username,
            question=data.message,
            stream=stream,
        )
    except ConflictError as exc:
        await stream.aclose()
        yield ServerSentEvent(data=AgentChatErrorEvent(code=exc.code), event="error")
        return
    yield _turn_event(live)
    async for event in _turn_events(live):
        yield event


@router.get("/chat/turns/{turn_key}", response_class=EventSourceResponse)
async def follow_chat_turn(
    turn_key: UUID,
    turn_runner: TurnRunnerDep,
    current_user: CurrentUserDep,
) -> AsyncIterable[ServerSentEvent]:
    """A running turn's stream, taken up again: every event so far, then each as it lands.

    What a reloaded tab calls with the `turn` id the history said is running.
    A turn that already ended - another reader's, one swept past
    `TURN_RETAIN_SECONDS`, or one still held but done - is one `error` of
    `not_found`: it was filed before it ended, so the transcript holds it.
    Measured before: a list read a moment before the end named the turn as
    running, the tab followed it, and the replay drew its question and answer a
    second time under the transcript that already held them. The retention is
    for a subscriber already reading when the turn ends, not for a new one.
    """
    live = turn_runner.get(str(turn_key), current_user.username)
    if live is None or live.done:
        yield ServerSentEvent(data=AgentChatErrorEvent(code=NOT_FOUND_CODE), event="error")
        return
    yield _turn_event(live)
    async for event in _turn_events(live):
        yield event


@router.delete("/chat/turns/{turn_key}")
async def stop_chat_turn(
    turn_key: UUID,
    turn_runner: TurnRunnerDep,
    current_user: CurrentUserDep,
) -> dict[str, bool]:
    """Stop the reader's running turn; it files its question and an answer marked stopped.

    A turn the runner no longer holds, or not the reader's, is a 404; one still
    held but already ended is stopped as a no-op.
    """
    turn_runner.cancel(str(turn_key), current_user.username)
    return {"ok": True}


@router.get("/chat/reports/{agent_run_id}")
async def get_chat_report(
    agent_run_id: UUID,
    agent_run_service: AgentRunServiceDep,
    current_user: CurrentUserDep,
) -> AgentChatReportReadResponse:
    """A report the chat handed off: its status and plan while it works, the report once done.

    Uncached on purpose: the runner writes the row outside any request, so no
    write path could invalidate a cache, and a cached answer would show a
    finished report as still running. The card polls this while the run works.
    """
    run = await agent_run_service.get_run(agent_run_id)
    steps = await agent_run_service.list_run_steps(agent_run_id)
    return AgentChatReportReadResponse(run=to_run_read(run), steps=to_step_read_list(steps))


@router.patch("/chat/reports/{agent_run_id}")
async def update_chat_report(
    agent_run_id: UUID,
    data: AgentRunUpdateRequest,
    agent_run_service: AgentRunServiceDep,
    agent_runner: AgentRunnerDep,
    current_user: CurrentUserDep,
) -> AgentChatReportReadResponse:
    """Stop a report that is waiting or working (`{"status": "STOPPED"}`).

    The stop is written to the row before the runner is told, so the row says
    `STOPPED` whichever process is executing it - that process reads the row
    between steps and stops without writing over it. A report that already
    ended is left as it ended.
    """
    run = await agent_run_service.update_run(agent_run_id, data, current_user.username)
    agent_runner.cancel(agent_run_id)
    steps = await agent_run_service.list_run_steps(agent_run_id)
    return AgentChatReportReadResponse(run=to_run_read(run), steps=to_step_read_list(steps))


@router.post("/chat/exports", responses={200: {"content": {XLSX_MEDIA_TYPE: {}}}})
async def export_chat_result(
    data: AgentChatExportRequest,
    session_factory: SessionFactoryDep,
    entity_queries: EntityQueriesDep,
    agent_api: AgentApiDep,
    disconnected: DisconnectedDep,
    current_user: CurrentUserDep,
    token: TokenDep,
) -> StreamingResponse:
    """A table's whole result as an Excel workbook - every row its bound page is one page of.

    The body is the page's `/state/<ref>/query`: a chat or report table binds
    at most fifty rows, and this reads the request again - an entity's rows off
    one server-side cursor, on a session of its own since the body outlives the
    handler - into a workbook written in constant memory, then hands the file
    over. A reader who leaves stops the read (`DisconnectedDep`). POST
    because the request is a body. A request naming no list tool, or arguments
    it refuses, is a 422 before the first byte (`query_export_tool_unknown`,
    `query_export_arguments_invalid`). The file is named in Korean
    (`filename*`, RFC 5987) with an ASCII name beside it for an old client.
    """
    reader = Reader(session_factory, entity_queries, agent_api, token, disconnected)
    export = exported(DOMAIN.tools, data.tool, data.arguments, reader)
    # `data.tool` names a declared tool here - `exported` refused any other.
    disposition = (
        f"attachment; filename=\"{data.tool}.xlsx\"; filename*=UTF-8''{quote(export.filename)}"
    )
    return StreamingResponse(
        export.body,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": disposition},
    )


@router.get("/chat/conversations")
async def list_chat_conversations(
    agent_conversation_service: AgentConversationServiceDep,
    agent_run_service: AgentRunServiceDep,
    turn_runner: TurnRunnerDep,
    current_user: CurrentUserDep,
    offset: OffsetQuery = 0,
    limit: LimitQuery = settings.items_per_user,
    sort: AgentChatConversationSortQuery = None,
    order: OrderQuery = "asc",
) -> Page[AgentChatConversationRow]:
    """The reader's own conversations; unsorted, the one that moved last comes first.

    Each beside what moves in it - the turn running now, a report at work, when
    it last settled - so the history and the nav draw their dots off one read.
    Uncached: every turn files a message, outside any write a cache could key on.
    """
    owner = current_user.username
    conversations = await agent_conversation_service.list_conversations(
        owner, offset, limit, sort, order
    )
    runs = await agent_run_service.list_conversation_runs(
        [conversation.conversation_id for conversation in conversations], owner
    )
    live = turn_runner.running(owner)
    rows = []
    for read, conversation in zip(
        to_conversation_read_list(conversations), conversations, strict=True
    ):
        turn = live.get(conversation.conversation_id)
        running = None if turn is None else (turn.turn_id, turn.question, turn.started_at)
        activity = AgentChatActivity.of(conversation, runs, running)
        rows.append(AgentChatConversationRow(conversation=read, activity=activity))
    return Page(items=rows, total=await agent_conversation_service.count_conversations(owner))


@router.get("/chat/conversations/by-key/{conversation_key}")
async def get_chat_conversation_by_key(
    conversation_key: str,
    agent_conversation_service: AgentConversationServiceDep,
    agent_run_service: AgentRunServiceDep,
    turn_runner: TurnRunnerDep,
    current_user: CurrentUserDep,
) -> AgentChatConversationRow:
    """One of the reader's conversations by the client's key - the chat URL's `?c=`.

    The history row the list would answer, found without paging to it: a link
    to a conversation past the first page opens it. A key nobody started, or
    another reader's, is a 404.
    """
    owner = current_user.username
    conversation = await agent_conversation_service.get_conversation_by_conversation_id(
        conversation_key, owner
    )
    if conversation is None:
        raise NotFoundError(conversation_key)
    runs = await agent_run_service.list_conversation_runs([conversation_key], owner)
    turn = turn_runner.running(owner).get(conversation_key)
    running = None if turn is None else (turn.turn_id, turn.question, turn.started_at)
    return AgentChatConversationRow(
        conversation=to_conversation_read(conversation),
        activity=AgentChatActivity.of(conversation, runs, running),
    )


@router.get("/chat/conversations/{agent_conversation_id}")
async def get_chat_conversation(
    agent_conversation_id: UUID,
    agent_conversation_service: AgentConversationServiceDep,
    current_user: CurrentUserDep,
) -> AgentChatHistoryReadResponse:
    """One conversation's whole transcript - prose, screens with their data, reports started.

    Another reader's conversation is a 404: the id says nothing about whose it is.
    What moves in it is the list row's `activity`, read beside it.
    """
    owner = current_user.username
    conversation = await agent_conversation_service.get_conversation(agent_conversation_id, owner)
    messages = await agent_conversation_service.list_messages(agent_conversation_id, owner)
    return AgentChatHistoryReadResponse(
        conversation=to_conversation_read(conversation),
        messages=to_message_read_list(messages),
    )


@router.delete("/chat/conversations/{agent_conversation_id}")
async def delete_chat_conversation(
    agent_conversation_id: UUID,
    agent_conversation_service: AgentConversationServiceDep,
    agent_checkpointer: AgentCheckpointerDep,
    current_user: CurrentUserDep,
) -> dict[str, bool]:
    """Forget one of the reader's conversations - its transcript and the agent's thread.

    A write to the agent's rows, no derived one. The thread goes with the
    transcript: a conversation asked again under the same id starts with no
    memory of the one deleted.
    """
    conversation_id = await agent_conversation_service.delete_conversation(
        agent_conversation_id, current_user.username
    )
    await agent_checkpointer.adelete_thread(chat_thread(str(current_user.id), conversation_id))
    return {"ok": True}


# ============================================================
# Functions
# ============================================================


def _turn_event(live: LiveTurn) -> ServerSentEvent:
    """The subscription's first event: the turn's id and how long it has run."""
    turn = AgentChatTurnEvent(turn_key=live.turn_id, duration_ms=live.elapsed_ms())
    return ServerSentEvent(data=turn, event="turn")


async def _turn_events(live: LiveTurn) -> AsyncIterator[ServerSentEvent]:
    """A live turn's pieces as the chat's events - the one translation both subscriptions use."""
    async for piece in live.follow():
        if isinstance(piece, ReportRequested):
            run = AgentChatRunEvent(agent_run_id=UUID(piece.agent_run_id))
            yield ServerSentEvent(data=run, event="run")
        elif isinstance(piece, TurnStep):
            yield ServerSentEvent(data=AgentChatStepEvent(phase=piece.phase), event="step")
        elif isinstance(piece, TurnSettled):
            yield ServerSentEvent(data=AgentChatEndEvent(text=piece.text), event="end")
        elif isinstance(piece, TurnFailed):
            yield ServerSentEvent(data=AgentChatErrorEvent(code=piece.code), event="error")
        else:
            yield ServerSentEvent(data=AgentChatPatchEvent(**piece.as_json()), event="patch")

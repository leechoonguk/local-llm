# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.core.widths import MESSAGE_LENGTH, TOOL_NAME_LENGTH
from app.models.agent.conversation import AgentConversation
from app.models.agent.run import AgentRun
from app.schemas.agent.conversation import AgentConversationReadResponse
from app.schemas.agent.message import AgentMessageReadResponse
from app.schemas.agent.run import QUEUED, AgentRunReadResponse
from app.schemas.agent.step import AgentStepReadResponse
from app.schemas.batch.run import RUNNING


# ============================================================
# Constants
# ============================================================

# The events a turn is made of, named on the wire so a client switches on the
# name rather than on the shape of `data`: the first event is `turn`, the id
# a client follows the turn by after a reload (`GET /<domain>/chat/turns/{turn_key}`)
# and stops it by; then the json-render screen arrives as `patch` events (RFC
# 6902 lines the client applies to its spec), a `run` when the turn handed a
# long analysis to a background report, a `step` when what the turn is doing
# changes (`AgentChatStepEvent`), and exactly one `end` - or `error` instead,
# since a stream that just stops is indistinguishable from a lost network.
ChatEvent = Literal["turn", "patch", "run", "step", "end", "error"]

# A conversation is named by the client, so a reload can keep asking the same
# one; the server files its refs and history under it (rule://backend-agent).
CONVERSATION_ID_PATTERN = r"^[A-Za-z0-9_-]{1,64}$"


# ============================================================
# Classes
# ============================================================


class AgentChatAskRequest(BaseModel):
    """One turn a reader sends: what they typed, in which conversation.

    The history is the server's, kept per conversation in the agent's store:
    the client sends one message and the id it has been using, never the
    transcript.
    """

    model_config = ConfigDict(extra="forbid")

    conversation_id: str = Field(pattern=CONVERSATION_ID_PATTERN)
    message: str = Field(min_length=1, max_length=MESSAGE_LENGTH)


class AgentChatTurnEvent(BaseModel):
    """The turn's id, said first: what a reconnecting client follows and a stop names.

    The turn runs on the server past this stream (`TurnRunner`); the stream is
    one subscription to it. `duration_ms` is how long the turn had run when this
    subscription took it up - a duration, not a time, so the client counts its
    progress line's seconds on from it without comparing two clocks. Measured
    before: every re-entry counted from 0 again.
    """

    model_config = ConfigDict(extra="forbid")

    turn_key: str
    duration_ms: int = Field(ge=0)


class AgentChatPatchEvent(BaseModel):
    """One json-render JSONL patch: the client applies it to the spec it is building.

    `value` is absent on a `remove`. A `/state/<ref>` patch carries a tool's
    result (or its `loading` placeholder); an `/elements/<id>` patch carries a
    primitive - composites are expanded before they reach the wire.
    """

    model_config = ConfigDict(extra="forbid")

    op: Literal["add", "replace", "remove"]
    path: str
    value: Any = None


class AgentChatEndEvent(BaseModel):
    """The turn is over: the screen's words, the transcript's text.

    An `*Event`, not a `*ReadResponse`: it is what the stream says at a
    moment, not a row read - it has no id to be keyed by and no revision to
    lock against, and calling it a read would owe both. The text is the one
    authoritative answer a client keeps for the history's title.
    """

    model_config = ConfigDict(extra="forbid")

    text: str


class AgentChatRunEvent(BaseModel):
    """The turn handed a long analysis to a background report run; the screen follows it.

    The id is all the stream says: the run lives far longer than the turn, so
    its progress is read from `GET /<domain>/chat/reports/{agent_run_id}`.
    """

    model_config = ConfigDict(extra="forbid")

    agent_run_id: UUID


#: What a turn turned to when a model call ended - the `step` event's `phase`.
AgentChatPhase = Literal["reading", "answering", "revising"]


class AgentChatStepEvent(BaseModel):
    """What the turn turned to when a model call ended, said when it changes.

    No result and no tool name: it is the reader's progress line between two
    patches - `reading` (a read was asked), `answering` (the screen is being
    composed), `revising` (a screen was refused and is being sent again).
    Measured: 76s of a 107s turn passed after the last read with nothing on
    the wire, while the model composed and resent its screen.
    """

    model_config = ConfigDict(extra="forbid")

    phase: AgentChatPhase


class AgentChatErrorEvent(BaseModel):
    """The turn ended badly, said inside the stream.

    A code, not a sentence: the client already maps codes to words
    (`serverErrorMessage`), and a message written here would be a second
    place the same failure is worded.
    """

    model_config = ConfigDict(extra="forbid")

    code: str


class AgentChatExportRequest(BaseModel):
    """The request a bound page is one page of, as its `/state/<ref>/query` holds it.

    The declared tool and its arguments - the page size left out: the export
    reads every row. The arguments are the tool's own, checked by it again.
    """

    model_config = ConfigDict(extra="forbid")

    tool: str = Field(min_length=1, max_length=TOOL_NAME_LENGTH)
    arguments: dict[str, Any] = Field(default_factory=dict)


class AgentChatReportReadResponse(BaseModel):
    """A report the chat handed off, as its card shows it: the run and the steps it took.

    A composition of reads, not a row: the run carries its own identity and
    revision, and each step its own.
    """

    model_config = ConfigDict(extra="forbid")

    run: AgentRunReadResponse
    steps: list[AgentStepReadResponse]


class AgentChatActivity(BaseModel):
    """What moves in a conversation outside any request of this client: the live turn, a
    working report, the last ending.

    `settled_at` is the latest of the conversation's last filed turn
    (`updated_at`) and its reports' `finished_at` - what a client compares with
    what it last saw to say "something ended while you were away".
    """

    model_config = ConfigDict(extra="forbid")

    running_turn_key: str | None
    #: The live turn's question - not filed until the turn ends.
    running_question: str | None
    #: When the live turn began: a transcript message filed after it is that
    #: turn's own, so a client never draws a turn that already ended as running.
    started_at: datetime | None
    report_running: bool
    settled_at: datetime | None

    @classmethod
    def of(
        cls,
        conversation: AgentConversation,
        runs: Sequence[AgentRun],
        running: tuple[str, str, datetime] | None,
    ) -> AgentChatActivity:
        """A conversation's activity off its reports and the turn running on it now.

        `runs` may be any of the reader's runs - those of other conversations are
        skipped; `running` is the live turn's `(turn_key, question, started_at)`,
        or None.
        """
        own = [run for run in runs if run.conversation_id == conversation.conversation_id]
        ended = [run.finished_at for run in own if run.finished_at is not None]
        return cls(
            running_turn_key=None if running is None else running[0],
            running_question=None if running is None else running[1],
            started_at=None if running is None else running[2],
            report_running=any(run.status in (QUEUED, RUNNING) for run in own),
            settled_at=max([conversation.updated_at, *ended]),
        )


class AgentChatConversationRow(BaseModel):
    """One conversation in the history list beside what moves in it."""

    model_config = ConfigDict(extra="forbid")

    conversation: AgentConversationReadResponse
    activity: AgentChatActivity


class AgentChatHistoryReadResponse(BaseModel):
    """One conversation and its transcript, in the order it was said.

    A composition of reads, not a row: the conversation carries its identity
    and revision, and each message its own.
    """

    model_config = ConfigDict(extra="forbid")

    conversation: AgentConversationReadResponse
    messages: list[AgentMessageReadResponse]

# ============================================================
# Imports
# ============================================================

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from deepagents import create_deep_agent
from deepagents.middleware.subagents import SubAgent
from langchain.agents.middleware import AgentMiddleware, ModelCallLimitMiddleware
from langchain_core.language_models import BaseChatModel
from langchain_core.tools import BaseTool
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.graph.state import CompiledStateGraph

from app.agent.harness.guards import (
    AnswersThrough,
    CallOrder,
    CheckedAnswer,
    ClosingCall,
    OfferedTools,
    PromptStamp,
    TypedArguments,
    UniformAnswers,
)
from app.agent.harness.role import Answer, Offer
from app.models.agent.prompt import AgentPrompt


# ============================================================
# Constants
# ============================================================

#: How many model calls a run's answer gets past its budget - each a retry of
#: the answer, never a substitute for it: a refused screen sent again fixed, a
#: closing call that answered nothing asked again. The budget (`model_calls`)
#: bounds the exploring; the answer is not cut off by it. Measured on oMLX
#: Qwen3.6-35B-A3B, three turns of one follow-up each ended on a screen the
#: closing call sent and `show_screen` refused (a column the rows lack, a
#: count written by hand, a Grid of 16) with no call left to send it fixed; and
#: in three of four runs the closing call and its one retry called
#: `query_entity`, which it does not hold `tool_choice` against.
ANSWER_RETRIES = 3

#: How many model calls a role that answers in words gets past its budget: one
#: after a closing call that called a tool anyway (refused, `ClosingCall`) -
#: the one retry it got inside the closing call before every retry became a
#: call of the run's own history.
WORDS_RETRIES = 1

#: What a run's graph is persisted by - the chat's conversation, one thread each.
Checkpointer = BaseCheckpointSaver


# ============================================================
# Functions
# ============================================================


def deep_agent(
    *,
    model: BaseChatModel,
    tools: Sequence[BaseTool],
    prompt: AgentPrompt,
    system_prompt: str,
    name: str,
    offered: Offer,
    answer: Answer | None,
    model_calls: int,
    middleware: Sequence[AgentMiddleware[Any, Any, Any]] = (),
    subagents: Sequence[SubAgent] = (),
    checkpointer: Checkpointer | None = None,
) -> CompiledStateGraph[Any, Any, Any, Any]:
    """A deep agent that is offered `offered`, and ends after `model_calls` model calls.

    The one constructor of an agent in this app (`check-backend-agent`), so
    every agent gets the same guards: the tool narrowing, LangChain's own
    `ModelCallLimitMiddleware` ending the run gracefully (`exit_behavior="end"`)
    rather than a graph that loops until its recursion limit raises, the last
    allowed call told it closes and taking the role's `answer` alone, or words
    when the role answers in words (`ClosingCall`), a role with an answer ending
    through it and only through it (`AnswersThrough`, `CheckedAnswer`) - and the
    stamp of the `agent_prompt` row whose rules open `system_prompt`. Every
    model call of a run is sent the same `system_prompt` and the same tools:
    what a step may call is told in the run's messages and held by refusals,
    so the history is only ever appended to. The model is an instance from
    `LlmModels` - never a `"provider:model"` string, which would build a client
    outside the row's timeout, retry and token.

    No backend is given, so the harness's files live in the graph state of the
    one run (`StateBackend`) - never on this host's disk, and no shell. The
    general-purpose subagent is replaced by the caller's own when it names
    one `general-purpose` (`subagent`); otherwise it exists but is only
    reachable through `task`, which is offered only when `offered` says so.
    `checkpointer` keeps the run's state on its thread (the chat's
    conversation); a run without one keeps it for the run alone.
    """
    return create_deep_agent(
        model,
        list(tools),
        system_prompt=system_prompt,
        middleware=[*middleware, *_guards(prompt, offered, answer, model_calls)],
        subagents=list(subagents),
        response_format=None if answer is None else answer.strategy,
        checkpointer=checkpointer,
        name=name,
    )


def subagent(
    *,
    name: str,
    description: str,
    prompt: AgentPrompt,
    system_prompt: str,
    tools: Sequence[BaseTool],
    offered: Offer,
    answer: Answer | None,
    model_calls: int,
    middleware: Sequence[AgentMiddleware[Any, Any, Any]] = (),
) -> SubAgent:
    """A subagent spec with the same guards `deep_agent` gives its parent.

    A subagent is its own graph: the parent's middleware does not reach it, so
    its narrowing and its call limit are stated again here, once.
    """
    spec: SubAgent = {
        "name": name,
        "description": description,
        "system_prompt": system_prompt,
        "tools": list(tools),
        "middleware": [*middleware, *_guards(prompt, offered, answer, model_calls)],
    }
    if answer is not None:
        spec["response_format"] = answer.strategy
    return spec


def recursion_limit(
    agent: CompiledStateGraph[Any, Any, Any, Any], model_calls: int, answered: bool
) -> int:
    """The graph's backstop, in supersteps: every node once per call the run may make, and a pass.

    Derived, so the call limit (`ModelCallLimitMiddleware`) is the one that
    bites whatever hooks the guards add - each hook is a node, and a model
    call's pass runs each at most once. Measured on the chat's fixed 60: the
    guards' three `before_model` notes made a six-call turn sixty-odd
    supersteps, and it died on `GraphRecursionError` as its closing call
    answered.
    """
    retries = ANSWER_RETRIES if answered else WORDS_RETRIES
    return (model_calls + retries + 1) * len(agent.get_graph().nodes)


def settled_answer(update: Mapping[str, Any]) -> dict[str, Any] | None:
    """The answer one graph update ended its run on - a node's `structured_response` - if any."""
    for node in update.values():
        if isinstance(node, Mapping) and node.get("structured_response") is not None:
            return dict(node["structured_response"])
    return None


def _guards(
    prompt: AgentPrompt, offered: Offer, answer: Answer | None, model_calls: int
) -> list[AgentMiddleware[Any, Any, Any]]:
    # The answer's guard sits before the call limit: after-model hooks run in
    # reverse, so the limit counts a call before the guard may send the model
    # back to answer (a jump skips the hooks not yet run, and a call the limit
    # never counted looped to the recursion limit). The notes the guards add
    # (a step's, the answer step's, the closing call's) are messages of the run,
    # added before the call that reads them. The answer is checked innermost,
    # so every guard outside it reads the reply as checked: an accepted answer,
    # or a refusal with nothing else to run.
    offer = OfferedTools(offered)
    answers: list[AgentMiddleware[Any, Any, Any]] = (
        [] if answer is None else [AnswersThrough(answer.name, offer.names)]
    )
    checked: list[AgentMiddleware[Any, Any, Any]] = (
        [] if answer is None else [CheckedAnswer(answer, offer.names)]
    )
    retries = WORDS_RETRIES if answer is None else ANSWER_RETRIES
    return [
        CallOrder(),
        UniformAnswers(),
        *answers,
        ModelCallLimitMiddleware(run_limit=model_calls + retries, exit_behavior="end"),
        offer,
        TypedArguments(),
        ClosingCall(model_calls, None if answer is None else answer.name, offer.names),
        PromptStamp(prompt),
        *checked,
    ]

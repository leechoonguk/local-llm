# ============================================================
# Imports
# ============================================================

from __future__ import annotations

import json
import re
from collections.abc import Sequence
from datetime import date
from typing import Any

from app.agent.reads.entity import (
    ENTITIES_TOOL_NAME,
    FACETS_TOOL_NAME,
    QUERY_TOOL_NAME,
    RELATED_TOOL_NAME,
    EntityCatalog,
)
from app.agent.reads.executor import state_value
from app.agent.reads.tool import KIND_MEANINGS, Tool
from app.agent.reads.toolkit import INSPECT_TOOL_NAME, set_arguments
from app.agent.screen.catalog import catalog_index
from app.core.exceptions import (
    AGENT_PROMPT_CHART_KEY_CODE,
    AGENT_PROMPT_COMPONENT_NAMED_CODE,
    AGENT_PROMPT_STATE_PATH_CODE,
    AGENT_PROMPT_TOOL_NAMED_CODE,
    AGENT_PROMPT_UNKNOWN_TOOL_CODE,
    AgentPromptError,
)
from app.engine.query import RankPage, today_kst
from app.models.agent.prompt import AgentPrompt
from app.models.component import Component
from app.schemas.page import Page


# ============================================================
# Constants
# ============================================================

# The written half of each prompt is an `agent_prompt` row (rule://backend-agent):
# an operator edits it in the admin screen and the next turn is told the edit.
# This module appends the generated half - today, the catalog, the tools' result
# models, earlier refs - and checks a row's words against what is declared.

# A tool name as a prompt writes one: `<domain>_<verb>_<noun>`.
TOOL_NAME_SHAPE = r"\b({domains})_({verbs})_[a-z0-9_]+\b"

# A path into a bound result as a prompt writes it: `/<ref>/data/items`.
BOUND_PATH = re.compile(r"/<ref>/([a-z_]+)(?:/([a-z_]+))?")

# A chart key a prompt names: `xKey 는 "key"`, `yKey: "row_count"`.
CHART_KEY = re.compile(r"\b(?:xKey|yKey|nameKey|valueKey)\b[^\"\n]{0,8}\"(\w+)\"")

# A call that answered and one that was refused, as `state_value` is handed
# them - read for the keys a bound result holds, so the check follows the
# executor rather than a copy of its keys.
RESULT_SHAPE: dict[str, Any] = {
    "status": "ok",
    "call_id": "",
    "count": 0,
    "total": 0,
    "row_total": 0,
    "data": {},
}
REFUSAL_SHAPE: dict[str, Any] = {"status": "error", "code": ""}

#: The row every agent's prompt opens with: what an agent of this app is, how
#: it reads and how it reads an answer. A role row (CHAT, REPORT, COLLECTOR, SUMMARY)
#: adds only what that role does differently - measured before the split, the
#: CHAT and COLLECTOR rows carried the same reading rules word for word, and
#: three revisions edited them in two places each.
AGENT_PROMPT = "AGENT"

#: What a chat turn's own message opens with (`turn_context`): the model reads
#: it as the turn's facts, sent beside the question rather than in the rules.
TURN_CONTEXT_HEADING = "# 이번 턴의 맥락 (읽는 사람이 쓴 말이 아니다 - 질문은 다음 메시지다)"

#: What a turn says of the question before it when that run never ended. The
#: question stays in the thread as it was asked - a thread is only appended to
#: - and this says it went unanswered and is still what a follow-up is read
#: against. Measured (oMLX Qwen3.6-35B): after a stopped "분류별 운영 중인 곳
#: 수를 알려줘", "그럼 그 분류만 몇 곳이야?" was answered with every status
#: (92,322) instead of the active 30,578 in 1 of 2 runs with the stopped
#: question's note alone, and in 1 of 5 with that note telling it to keep the
#: question's conditions - the note far back in the thread, the new question
#: last. This note sits right before the new question.
STOPPED_NOTE = (
    "바로 앞의 질문 「{question}」 은 답하기 전에 중지되었다 - 그 질문에 따로 답하지 않는다. "
    "이번 질문이 그 질문을 이어 묻는 것이면('그럼', '그중', '~만' 등) 그 질문의 대상과 "
    "조건(상태·기간·지역 등)을 그대로 이어받고, 이번 질문이 바꾼 것만 바꿔 답한다."
)


# ============================================================
# Functions
# ============================================================


def composed(agent: AgentPrompt, role: AgentPrompt) -> str:
    """The written half of a role's prompt: the common `AGENT` rules, then the role's own."""
    return f"{agent.rules.rstrip()}\n\n{role.rules}"


def system_prompt(rules: str, catalog: Sequence[Component], tools: Sequence[Tool]) -> str:
    """The chat's system prompt: rules, the answer's language, the catalog and the entities.

    The same for every turn of every conversation until a row or a declaration
    changes. What one turn knows - today, the calls earlier turns made, the
    subject - is that turn's own message (`turn_context`): a replayed thinking
    block is accepted only under the `system` it was made with, and the
    prompt cache reads the unchanged prefix. Measured on conversation
    9ca9c4a4: the subject line written here changed the prompt between two
    turns, and every later turn was refused before its first call.
    """
    return "\n".join([rules, _language(), *_reference(catalog, tools)])


def turn_context(
    earlier: dict[str, dict[str, Any]],
    subject: dict[str, Any],
    today: date,
    tools: Sequence[Tool],
    stopped: str | None,
) -> str:
    """What one chat turn knows beside its question: today, earlier calls, the subject, a stop.

    Sent as the turn's own message before its question and kept in the thread,
    so the history is only ever appended to - the next turn adds its own.
    """
    parts = [TURN_CONTEXT_HEADING, _today(today)]
    if earlier:
        parts.extend(_earlier(earlier, subject, tools))
    if stopped is not None:
        parts.append(STOPPED_NOTE.format(question=stopped))
    return "\n".join(parts)


def _earlier(
    earlier: dict[str, dict[str, Any]], subject: dict[str, Any], tools: Sequence[Tool]
) -> list[str]:
    """The conversation's earlier calls, each as the model would make it, and its subject.

    Measured on conversation fc972aed: asked "거기서 제일 많은 거" after a
    list narrowed by a record and a category, the model ranked the record's every
    row - the category was dropped - and the next answer named that ranking
    after the category it no longer held. Re-writing the conditions was the model's to get
    right; now it says only whether a question continues the subject
    (`query_entity`'s `continues`) and the server carries the conditions
    (`Toolkit._query`). Each call is listed with the conditions it set, in ref
    order, and the subject with the conditions a follow-up is run with.
    """
    aliases = EntityCatalog(tools).aliases()
    ordered = sorted(earlier.items(), key=lambda item: _ref_number(item[0]))
    lines = [
        "## 앞선 턴에서 부른 결과 - ref 그대로 화면에 묶을 수 있다(서버가 그 결과를 다시 "
        f"읽어 화면에 넣는다). 값만 필요하면 {INSPECT_TOOL_NAME} 로 본다. 조건이 다른 결과가 "
        "필요하면 다시 부른다 - 조건이 다른 ref 를 답으로 대신 쓰지 않는다.",
        f"'거기서', '그중', '그것'처럼 앞을 가리키는 질문과, 앞 결과에 나온 이름을 "
        f"골라 묻는 질문('그 중 두 번째 것')은 지금 주제를 잇는다 - {QUERY_TOOL_NAME} 에 "
        "continues=true 를 주면 서버가 지금 주제의 조건을 그 호출에 함께 건다(답의 carried). "
        "조건을 다시 쓰지 않아도 된다. 새 주제를 꺼낼 때만 continues=false. "
        "앞선 답이 틀렸다는 말이면 조건을 하나씩 확인해 다시 부르고, 답에 쓴 조건을 말한다.",
    ]
    for ref, call in ordered:
        tool = aliases.get(call["tool"], call["tool"])
        args = set_arguments(call["args"])
        entry = {"ref": ref, "tool": tool, "args": args, "total": call["total"]}
        lines.append(json.dumps(entry, ensure_ascii=False))
    if subject:
        lines.append(f"지금 주제의 조건: {json.dumps(subject, ensure_ascii=False)}")
    return lines


def _ref_number(ref: str) -> tuple[int, str]:
    """A ref's place in the conversation: `r10` after `r9`, not between `r1` and `r2`."""
    digits = ref.lstrip("r")
    return (int(digits), ref) if digits.isdigit() else (0, ref)


def report_prompt(
    rules: str, catalog: Sequence[Component], tools: Sequence[Tool], today: date
) -> str:
    """The report writer's system prompt: how a report is planned, gathered and laid out."""
    return "\n".join([rules, _today(today), *_reference(catalog, tools)])


def collector_prompt(rules: str, tools: Sequence[Tool], today: date) -> str:
    """The collector's system prompt: the rules and the tools' result models, no catalog."""
    return "\n".join([rules, _today(today), *_reference([], tools)])


def summary_prompt(rules: str, tools: Sequence[Tool], today: date) -> str:
    """The summarizer's system prompt: the rules, today and the tools' result models, no catalog.

    It reads results the writer hands it by ref and draws nothing, so it is
    told what a result holds and which day the periods count back from - as
    the collector is - and never which components there are.
    """
    return "\n".join([rules, _today(today), *_reference([], tools)])


def assembled_prompt(
    prompt: AgentPrompt,
    rules: str,
    agent: AgentPrompt,
    catalog: Sequence[Component],
    tools: Sequence[Tool],
) -> str:
    """The system prompt the row's agent would be given now, with `rules` as its written half.

    What the preview shows an operator: the words they typed, and after them
    what the code appends - so an edit is read in the place the model reads it.
    A role row's preview opens with the active `AGENT` rules, as its agent's
    prompt does; the `AGENT` row's own preview is read as the chat's. A chat
    turn's earlier refs belong to a conversation, and a preview has none.
    """
    today = today_kst()
    written = rules if prompt.code == AGENT_PROMPT else f"{agent.rules.rstrip()}\n\n{rules}"
    if prompt.code == "REPORT":
        return report_prompt(written, catalog, tools, today)
    if prompt.code == "COLLECTOR":
        return collector_prompt(written, tools, today)
    if prompt.code == "SUMMARY":
        return summary_prompt(written, tools, today)
    opening = turn_context({}, {}, today, tools, None)
    return f"{system_prompt(written, catalog, tools)}\n\n{opening}"


def check_rules(rules: str, tools: Sequence[Tool], catalog: Sequence[str] = ()) -> None:
    """Refuse words the declarations do not back: a tool, a component, a bound path, a chart key.

    A declared data tool is refused too: the generated "툴 종류" section is
    the one list of names, so a rule says "rank 툴" rather than keeping its own.
    A catalog component's code is refused for the same reason: how it is used
    is its row's `description`, which the prompt lists - a rule that said
    "그래프는 BarChart" was a second copy that no edit of the row reached.

    The same vocabulary `check-backend-agent` holds code and rows to, applied
    where a row is written - an edit here never passes `make verify`, so the
    save is the gate. A tool name nothing declares is a call nothing answers,
    a `$state` path outside what a bound result holds reads nothing, and a
    chart key that is no item field plots nothing.
    """
    declared = {tool.name for tool in tools}
    domains = sorted({name.split("_")[0] for name in declared})
    verbs = sorted({name.split("_")[1] for name in declared})
    shape = re.compile(TOOL_NAME_SHAPE.format(domains="|".join(domains), verbs="|".join(verbs)))
    for name in (match.group(0) for match in shape.finditer(rules)):
        if name not in declared:
            raise AgentPromptError(
                f"names tool {name}, which no tool module declares",
                AGENT_PROMPT_UNKNOWN_TOOL_CODE,
            )
    for name in named_tools(rules, tools):
        raise AgentPromptError(
            f"names tool {name} - a rule speaks of a kind (search, rank, lookup, detail); "
            "the prompt lists each kind's tools from their declarations",
            AGENT_PROMPT_TOOL_NAMED_CODE,
        )
    for code in _named_components(rules, catalog):
        raise AgentPromptError(
            f"names component {code} - how a component is used is its own description; "
            "the prompt lists the catalog",
            AGENT_PROMPT_COMPONENT_NAMED_CODE,
        )
    state_keys = sorted(set(state_value(RESULT_SHAPE)) | set(state_value(REFUSAL_SHAPE)))
    # A ranking's page carries `row_total` beside a page's own fields.
    page_keys = sorted(set(Page.model_fields) | set(RankPage.model_fields))
    for path, first, second in (match.group(0, 1, 2) for match in BOUND_PATH.finditer(rules)):
        if first not in state_keys or (first == "data" and second not in (None, *page_keys)):
            raise AgentPromptError(
                f"binds {path}, but a bound result holds {state_keys} and its data {page_keys}",
                AGENT_PROMPT_STATE_PATH_CODE,
            )
    item_fields = {field for tool in tools if tool.bound() for field in tool.item_fields()}
    for key in (match.group(1) for match in CHART_KEY.finditer(rules)):
        if key not in item_fields:
            raise AgentPromptError(
                f'chart key "{key}" is no field of any tool\'s item model',
                AGENT_PROMPT_CHART_KEY_CODE,
            )


def _named_components(text: str, catalog: Sequence[str]) -> list[str]:
    """The catalog codes a written wording names, as whole words, in catalog order."""
    return [code for code in catalog if re.search(rf"\b{code}\b", text)]


def named_tools(text: str, tools: Sequence[Tool]) -> list[str]:
    """The declared data tools a written wording names, in declaration order.

    A rule or a component description that lists tools is a second list of
    names: the next tool is missing from it and a renamed one dangles. The
    wording speaks of a kind; `_reference` generates which tools each kind has.
    """
    return [tool.name for tool in tools if re.search(rf"\b{tool.name}\b", text)]


def _today(today: date) -> str:
    """The date a relative period is counted back from.

    A model knows the year it was trained in, not the one it runs in. Measured
    on gemini-3.1-flash-lite, 2026-09: "최근 3년" was read as 2022-2024, and a
    business whose six failures were all in 2026 was reported as having none.

    A day after today is the source's typo, not the newest row: measured on
    a ledger table, seven records dated 2103 led every "newest" table
    over 1.85M rows, an answer called them the latest, and the follow-ups
    retyped them by hand, each differently.
    """
    return (
        f"## 오늘\n오늘은 {today.isoformat()} 이다. '최근 N년' 같은 기간은 오늘부터 거꾸로 센다. "
        "오늘보다 뒤의 날짜는 원천 자료의 오기다: '최신'·'가장 최근'을 찾는 조회는 날짜 조건을 "
        "오늘 이하로 함께 걸고, 결과에 그런 날짜가 보이면 최신으로 소개하지 않고 오기로 보인다고 "
        "말한다. 날짜는 결과의 날짜 필드를 바인딩해 보이고, 문장에 손으로 옮겨 쓰지 않는다."
    )


def _language() -> str:
    """The chat answers in the language it was asked in.

    The rules are written in Korean, and the model took that for the answer's
    language: measured on the English UI, "How many gochujang item reports
    are there?" was answered with a Korean title and Korean sentences.
    """
    return (
        "## 답의 언어\n화면의 문장(제목, 설명, 주석)은 질문과 같은 언어와 문자로 쓴다: 영어로 "
        "물으면 영어로 답하고, 한국어로 물으면 제목도 한국어다 - 일본어·중국어 제목을 달지 "
        "않는다. 결과가 준 값과 코드는 그대로 둔다."
    )


def _reference(catalog: Sequence[Component], tools: Sequence[Tool]) -> list[str]:
    """The catalog's index and the entities' index - what there is, not how it is used.

    An entity's own tools are not listed: the model reaches them through
    `query_entity`, `entity_facets` and `describe_entities`, and the index
    names each entity once. The tools offered by name are not listed either:
    each describes itself (`Tool.description`), and a bound answer names its
    row's `fields` - measured, the prompt's own list of tools and result
    models repeated both, 815 characters every call.
    """
    entities = EntityCatalog(tools)
    parts = catalog_index(catalog)
    parts.append(
        f"## 조회 엔티티 ({QUERY_TOOL_NAME} 로 읽고, group_by 를 주면 순위. "
        f"조건 열의 뜻·연산자는 {ENTITIES_TOOL_NAME}, 선택 값은 {FACETS_TOOL_NAME}, "
        f"한 행에서 엣지를 따라 이어진 행은 {RELATED_TOOL_NAME})"
    )
    parts.append(f"- search 는 group_by 없이: {KIND_MEANINGS['search']}")
    parts.append(f"- rank 는 group_by 를 주고: {KIND_MEANINGS['rank']}")
    parts.extend(entities.index())
    return parts

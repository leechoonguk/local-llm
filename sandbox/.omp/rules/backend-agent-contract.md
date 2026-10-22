---
description: Backend agent contract — five clauses every role and tool keeps (input taken or refused, one answer shape, artifacts whole or refused, a role closing on its answer tool, numbers bound), each held by a check and a test
globs:
      - backend/app/agent/harness/answer.py
      - backend/app/agent/roles/chat.py
      - backend/app/agent/roles/report.py
      - backend/app/agent/screen/place.py
      - backend/app/agent/reads/entity.py
      - backend/app/agent/reads/toolkit.py
      - backend/app/agent/harness/build.py
      - backend/app/agent/harness/guards.py
      - backend/app/agent/harness/role.py
      - backend/tests/agent/test_contract.py
      - .omp/hooks/lib/backend-agent-contract.ts
alwaysApply: false
---

# Backend Agent Contract

A model produces what a tool **accepts** and reads what an answer **names** -
never what a rule describes. Every failure measured on two models
(gemini-3.1-flash-lite, oMLX Qwen3.6-35B) was a tool that took something it
could not keep, or a protocol that left the model nothing to answer with:

| What the system allowed | What the model did | Clause |
|---|---|---|
| `value: {}`, `props: {"type": "object"}` with no properties | filled them with a JSON string, a cut string | 1 input |
| two `raw_material_code=` conditions, the second kept silently | counted one code's rows as both's (Qwen) | 1 input |
| a JSON-schema tool called unchecked (LangChain checks model schemas only) | sent an element as a string; the report run died on `'str' object has no attribute 'get'` (Qwen) | 1 input |
| "= 를 쓴다" in a refusal's sentence | went to another entity | 2 answer |
| a type refusal that quoted the value before its reason, cut at 240 characters | read no reason, sent `elements` as a JSON string twice more (Qwen) | 2 answer |
| three detail reads answered at a 40-entry list cut, ~37k tokens | the prompt went 9.5k → 46.7k tokens, every later call took minutes, the turn timed out (Qwen) | 2 answer |
| a screen whose children were never sent, answered `ok` | stored a report of eight empty cards as SUCCEEDED; three chat screens a bare `Stack` (Qwen) | 3 artifact |
| "화면은 JSONL 패치로" in a wording | wrote nothing, or fenced it (both models) | 3 artifact |
| `{"id": "root", "type": "Stack", "children": ["root"]}` beside its Table, accepted, framed under the call's `root` | stored a Stack holding itself; the reader's tab rendered it forever (Qwen) | 3 artifact |
| a binding into a detail read's ref, a ref on no screen, accepted | a product's KeyValue bound fifteen paths that drew fifteen blanks (Qwen) | 3 artifact |
| a closing call offered no tool, while the screen is a call | wrote `<tool_call><function=show_screen>…` as prose, five turns of eighteen (Qwen) | 4 protocol |
| a chat turn free to end in words | ended in prose before ever calling `show_screen`, three turns of eighteen (Qwen) | 4 protocol |
| every tool still offered after a refused screen | spent its calls on more reads and `describe_components`, five turns of eighteen ran out before answering (Qwen) | 4 protocol |
| `tool_choice="required"` alone | oMLX ignores it and answers in prose (probed directly), so the reminder, not the choice, is what holds there | 4 protocol |
| a Metric's value typed by the model | copied a number from the wrong ref (Gemini) | 5 data |

So the contract is five clauses. Each is held by a static check, a test over
**every** tool or role (found, not listed), and the eval, which tags every
problem it names with the clause it breaks.

## The Five Clauses

| # | Clause | Standard | Static (`check-backend-agent-contract`) | Test (`tests/agent/test_contract.py`) | Measured (a live turn, read with `make agent-trace`) |
|---|---|---|---|---|---|
| 1 | **input** | every argument typed and described; a top-level value sent as the JSON text of its own type (`where: "[\"a\"]"`, `limit: "50"`) is read as the value it spells, by the guard (`_decoded`) - a text is no guess, and Qwen writes the closing call's arguments that way; **a call its schema does not admit is refused before the tool runs** (`TypedArguments`, every agent's guard; a role's answer by `CheckedAnswer`, since a JSON-schema `ToolStrategy` hands its arguments back unchecked); every condition **taken or refused, never dropped** | a hand-written `*_SCHEMA` has no `{}` property, no object without `properties` | every offered tool and every role's answer typed through; every hand-written schema, sent each property mistyped, refused by path and never run; two conditions on every condition column of every entity - both reach the tool or it refuses | `[input]` - the report's subject |
| 2 | **answer** | one shape, **bounded** (a detail item's lists are cut until it fits `INSPECT_MAX_CHARS`, totals beside); a refusal is a registered code whose `problems` say what was wrong - **the reason first**, never a quoted value - and whose `options` are values to send as they are | `refused(` names a constant `harness/answer.py` declares; every code has `errors.<code>` in each locale | every code declares what its fields carry | `[answer]` - a bound call that failed |
| 3 | **artifact** | an answer that takes a screen takes it **whole or refuses it with every reason, placing nothing**: root among the elements, every child sent, an id sent twice given one of its own and an unnamed element hung under the root, every `props` a JSON object, every type in the catalog, every element valid by its row, no binding into a ref a lookup or detail answered (`Toolkit.read`); **a tree from its root** - a child listing its own element or listed twice is read once and never itself, a loop or a child of two parents is refused (`tangled`), and the chat frames the root that was placed, held to the same (`_framed`); `Screen.spec` stores nothing that is no tree; **a row of a record opens it** - a bound page names the entity its rows are (`query.record`: an entity's own rows by their `id`, an edge's target) and a ranking grouped by a record's own key names that record with the key (`record_key`, `executor.RANK_RECORDS` - the domain's `rank_records`: an ISBN the title), so no table of records is a dead end - measured: a ranking of the top five registrants drew five registration numbers with no way to any record | no tool takes a `screen` string | every answer with an `elements` argument refuses a root that is no element and a child never sent; `_query` names the record of an entity's page and of a ranking by a record's key (`tests/agent/reads/test_executor.py`) | `[artifact]` - the screen's tree, its types and props; a table of records whose request names no record |
| 4 | **protocol** | a role declares its **answer** (`Answer(name, description, schema, check)` - LangChain's `response_format`, a `ToolStrategy` - or `None`: it answers in words) and **ends through it alone**: every call must call, words alone are asked again, **once this run's answer was refused it alone is taken (the answer step)** - told so once, every other call refused - an earlier turn's refusal in the thread is not this run's (`run_from`) - the run ends on the accepted answer, its `structured_response` (`AnswersThrough`, `CheckedAnswer`), a reply that sends it twice is refused `answer_repeated`, an answer its step does not offer is refused `tool_not_offered`, a chat turn whose answer was never accepted is `agent_answer_missing`, never an empty answer, and the last call it may make is told it closes and may only answer (`ClosingCall`) - every call of the run sent the same tools and system (rule://backend-agent, The Request Prefix) | `answer=` is the role's builder (`_screen_answer(…)`, `desk.answer()`) or `None`; an `Answer(name=…)` names a `*_TOOL_NAME`; no `response_format=` outside `harness/build.py` and `harness/guards.py` | (`tests/agent/harness/test_build.py`, `test_guards.py`, `test_prefix.py`, `roles/test_chat.py`) a call is forced, words are reminded, a refused answer is told and runs nothing beside it, acceptance ends the run; the closing call is told it closes and its other calls are refused, and a step that does not offer the answer closes in words; one tools and one system over the run | `[protocol]` - the turn ended, drew, filed, planned |
| 5 | **data** | a number on a screen is bound to a ref, never typed; the answer agrees with SQL | (rule://backend-agent, `readOnly` props) | - | `[data]` - bindings, rankings, totals against SQL |

## The Roles

One agent definition, three roles (rule://backend-agent). A role is its
offered tools, its answer, its call budget, and a short `agent_prompt` row:

| Role | Built by | Offered | Answer | Model calls | Output |
|---|---|---|---|---|---|
| chat | `chat.run_turn` (`deep_agent`, its conversation's checkpointer) | reads, `describe_*`, `request_report`, `show_screen` | `_screen_answer` (`SHOW_TOOL_NAME`) | `MODEL_CALLS` | `show_screen(title, root, elements)` - the screen under its title, its words elements of it; the turn ends on acceptance |
| report planner | `report.report_agent` (`deep_agent`) | by step (`_planner_steps`, a `Steps`): plan, collect, write - every step's tools sent, the step's taken | `ReportDesk.answer()` (`SUBMIT_TOOL_NAME`) | `PLANNER_MODEL_CALLS` | `submit_report(title, root, elements)`; the run ends on acceptance |
| collector | `report.report_agent` (`subagent`) | reads | `None` | `COLLECTOR_MODEL_CALLS` | `{results, note}` gathered by the harness (`handing_back`) |

The one answer shape every tool answers in:

```json
{"status": "ok" | "error", "tool": "<name called>", "ref": "r3" | null,
 "result": {...} | null,
 "error": {"code": "<registered>", "problems": ["..."], "options": ["..."]} | null}
```

A run's own ending (`agent_run.error_code`: `agent_run_timeout`, …) is not a
tool's refusal: it is raised and worded under rule://backend-exceptions.

## Adding A Tool, A Refusal, A Screen Tool, A Role

1. A tool: every property `type` + `description`, `enum` for a closed set,
   an object's `properties` named or a JSON text; a value it cannot keep is
   refused, never dropped. Verify: `make -C backend test-fast t=tests/agent/test_contract.py`.
2. A refusal: a row in `REFUSALS`, its `*_CODE` constant below it,
   `errors.<code>` in `ko.ts` and `en.ts`. Verify: `make check-backend-agent-contract`.
3. A screen answer: `**ELEMENTS_SCHEMA` in its schema and `place_elements`
   in its check - the contract test finds it by its `elements` argument.
4. A role: `deep_agent(` or `subagent(` with `offered`, `answer` (an
   `Answer` whose `check` returns `Accepted(value, result)` - the run's
   `structured_response` and what the model is told - or a `refused(…)`
   answer) and `model_calls` - its answer's name among what its last step
   offers.

## Never Do These

- Declare a schema property as `{}` or an object without `properties`.
- Keep one of two values a parameter cannot hold both of - refuse the call.
- Repair a call its schema does not admit inside the tool (a bare string read
  as a list, a missing argument defaulted) - the guard refuses it by path;
  the one reading it does is a JSON text of the type the schema takes.
- Accept part of a screen: place a tree only when it is whole.
- Answer `refused(…, "literal")` or a `*_CODE` declared outside `harness/answer.py`.
- Put what a refusal needs the model to send in the sentence alone - put the
  value in `options`.
- Name a role's answer with a literal, pass `response_format=` past
  `Answer.strategy`, let a role with an answer end in words, or close it on
  anything but its answer.
- Hold a step, the answer step or the closing call by changing a request's
  `tools` or `system`, or by rewriting a message the run was sent - say it in
  a message of the run and refuse the call (rule://backend-agent, The Request
  Prefix).
- Describe a tool's usage in an `agent_prompt` row - the tool's description
  and schema are where a model reads it (rule://backend-agent, Agent Prompts).

## Enforcement

`check-backend-agent-contract` (`lib/backend-agent-contract.ts`) owns:

| Invariant | Fires when |
|---|---|
| registered refusals | a `refused(` (or a `_refused(` wrapper) names a constant `harness/answer.py` does not declare, or a literal; a `*_CODE` in `harness/answer.py` is no row of `REFUSALS` |
| worded refusals | a registered code has no `errors.<code>` in a locale |
| typed hand-written schemas | a `*_SCHEMA` dict under `app/agent/` has a `{}` property or an object with no `properties` |
| typed screens | a `*_SCHEMA` takes `screen` as a string |
| named answers | an `answer=` is neither a role's builder (`_*_answer(…)`, `<x>.answer()`) nor `None`; an `Answer(name=…)` is no `*_TOOL_NAME`; a `response_format=` outside `harness/build.py` and `harness/guards.py` - each pattern proven first on planted cases (an inline `Answer(`, a literal name, the old `Terminal(`, a `ToolStrategy` past the answer, the names in a docstring) |
| the contract test exists | `tests/agent/test_contract.py` is missing |

`tests/agent/test_contract.py` holds what only Python can read, over every
tool and entity there is: clause 1 (typed through; taken or refused), clause 2
(the registry), clause 3 (whole or refused).

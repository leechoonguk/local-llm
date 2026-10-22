---
name: agent-trace
description: Read one chat conversation's flow out of Phoenix - every turn and every report it started, as the tree of model calls and tool calls with what went in and what came back - starting from the chat URL. Use when the user asks to check a conversation in Phoenix, trace why the chat answered as it did, why a tool was called, refused or skipped, what a report's collector did, or where time or tokens went.
enforced-by: []
---

# Agent Trace

A chat answer is a chain of decisions nobody sees on screen: which tool the
model called, with which conditions, what the tool answered, what the next
call did with it, what the screen refused. Phoenix holds all of it. This skill
is the way in from the one thing a reader has in hand - the chat URL.

This is a procedure skill: it owns no check of its own. What it reads is
guaranteed by rule://backend-agent (Tracing: every root carries the
conversation as `session.id`; tool spans carry `agent.ref`, `agent.call_id`,
the envelope) and held by `check-backend-agent` in `make verify`.

## The ids

| On screen | In Phoenix | Relation |
|---|---|---|
| `/library/chat?c=<conversation_id>` | **session** `session.id = <conversation_id>` | one to one - the same string |
| one question and its answer | one **trace** of root `agent.turn` | a turn is one request |
| a report card | one **trace** of root `agent.report`, `agent.agent_run_id` | in the conversation's session |
| a tool's result on screen (`r1`) | a TOOL span with `agent.ref = r1`, `agent.call_id` | the result body is in Redis under that call id, never on the span |

A trace id cannot be the conversation id: a trace is one request, a
conversation is many, and OpenTelemetry makes each trace id random. The
session is the conversation, and it is looked up by the conversation id as is:
`GET /v1/sessions/<conversation_id>`.

## Workflow

### 1. Read the flow

```bash
make agent-trace c='http://localhost:15173/library/chat?c=8d7bc3f0-168a-4285-a28f-c31ce3e41e87'
make agent-trace c=8d7bc3f0-168a-4285-a28f-c31ce3e41e87      # the id alone works too
```

It reads Phoenix where the backend exports to (`PHOENIX_BASE_URL`,
`PHOENIX_ADMIN_SECRET`, `PHOENIX_PROJECT_NAME` in `backend/.env`) and prints:

```
session <id> — 3 trace(s) — <Phoenix session URL>

== agent.turn 2026-09-30T12:08:07 13.7s UNSET
   <Phoenix trace URL>
   asked: 영어 책 중 대출 많은 것 보고서로 정리해줘
   LLM 2.1s prompt 8936 tok → query_entity
   TOOL query_entity 0.3s {"where": [...], "entity": "title"} → ok total 2
      TOOL library_search_titles r1 0.3s {...} → ok total 2
   LLM 3.0s prompt 9843 tok → request_report
   TOOL request_report 0.0s ... → ok QUEUED
   LLM 4.7s prompt 9954 tok → "…보고서 작성을 시작했습니다…"
```

Per line: an `LLM` call's time, prompt tokens and what it produced (the tools
it called, or its text); a `TOOL` call's arguments and the answer the model
**read** (`ok total N`, `error <code> [problems]`, a hand-back's
`ok results [r1 total N, …] note "…"`, a plan's `ok todos N`, a description's
`unknown [...]`) - the tool message of the next model call's input, matched by
`tool_call_id`, since the span itself holds what the tool returned before it
was put in the one answer shape. A line marked `(raw)` found no model call
that read it. Nested, the declared tool the executor ran, its ref and its
envelope. A report's collector (`task`) nests its own calls. A root's `screen refused` line is `Screen.refused` - elements the
screen dropped and why.

### 2. Read it for the question asked

| Question | Where it shows |
|---|---|
| Why is the number wrong? | the `TOOL` line that produced the ref the screen binds: its entity, `where`, `group_by` |
| Why did it take so long? | the seconds per `LLM` and `TOOL` line; a `14.6s` rank is the query, a string of LLM lines is the model |
| Why did the answer say a report started? | whether a `TOOL request_report … → ok QUEUED` line exists in that turn |
| Why is a table empty? | `screen refused`, or the `columns` against the ref's rows (rule://backend-agent, The Turn On The Wire) |
| What did the report's collector actually read? | the lines nested under `TOOL task` |
| A provider failure? | `LLM … ERROR` lines (`503`, `429`) - a report retries them, a chat turn does not |

### 3. Open it in Phoenix when the tree is not enough

The session and trace URLs in the output open the Phoenix UI (it asks for a
login; the API the command uses takes the bearer). The UI shows the full
prompt each model call was sent - the system prompt, the tool schemas, the
history - which the flow deliberately leaves out.

## Traps, each one measured

- **The executor's tool span is not a child of the call it ran for.** The
  LangChain instrumentor's spans are not the current context while a tool
  runs, so `library_search_*` spans are parented to the root and sorted last.
  The command places each under the framework TOOL span whose time holds it;
  in the Phoenix UI they still hang off the root.
- **A report filed before its span joined the conversation** lives in a
  session of its own, `agent_run:<id>`. The command finds those through the
  conversation's `agent_run` rows and prints them in time order with the turns.
- **A turn traced before its graph run named the session** lives under the
  checkpointer's thread, `chat:<user id>:<conversation id>`: the instrumentor
  took `session.id` off LangGraph's `thread_id`. The command reads that session
  beside the conversation's, found through the conversation's owner.
- **A tool the model named that nobody declared** leaves an LLM line
  (`→ title:library_search_titles`) and no TOOL line: the call was
  refused as `tool_not_offered` before any tool ran.
- **The prose is not the proof.** An answer that says "보고서 작성을 시작했습니다"
  with no `request_report` line under it started nothing (measured on this
  conversation's third turn).

## Never Do These

- Take a trace id for a conversation id, or look for one trace per
  conversation - a conversation is a session of traces.
- Read a tool's result off a span; the span carries the envelope, the body is
  in Redis under `agent.call_id`.
- Put a result body on a span to make the flow richer (rule://backend-agent).

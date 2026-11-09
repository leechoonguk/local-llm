---
description: Backend agent — the chat and report deep agents, the tool contract (bind / inspect), the background runner, the Redis tool store, the LLM models, their registration standard and Phoenix tracing
globs:
      - backend/app/agent/**/*.py
      - backend/app/core/llm.py
      - backend/app/core/tracing.py
      - backend/app/schemas/llm.py
      - backend/app/services/llm.py
      - backend/alembic/versions/*_llm.py
      - .omp/hooks/lib/backend-agent.ts
alwaysApply: false
---

# Backend Agent

One agent definition (`deep_agent` / `subagent` in `app/agent/harness/build.py`) runs in
three roles over one data domain's services - the domain the registry names
(`app/agent/registry.py`, the library today; The Domain below) - all reading
data through the same declared tools. A role is a tool subset and a short role wording; what every role is -
how it reads, how it reads a tool's answer - is the one `AGENT` wording each
role's prompt opens with. The role an agent calls is described by the tool
that calls it (`request_report`, `task`), never by the called role's own rules:

- **The chat** answers one turn with a screen - a typed answer,
  `show_screen(root, elements)` (its `response_format`), its words elements of
  it, placed and streamed as it lands (rule://backend-agent-contract). Its conversation
  is a checkpointer thread (Conversations). It is offered the declared tools,
  `query_entity`, `query_related`, `entity_facets`, `describe_entities`, `inspect_ref`,
  `describe_components`, `request_report` and `show_screen` — a query entity's own tools are
  reached through `query_entity`, never offered one by one — nothing the harness mounts on its own
  (filesystem tools, `task`), and no subagent: every extra model hop is latency
  before the first patch and a second place a number could be retyped.
- **A report** is a background run (`agent_run`) the chat hands off with
  `request_report` when a question needs many reads and an interpretation
  ("이 저자의 최근 몇 년치 소장·대출을 분석해 보고서로 정리해줘"). A planner
  runs a fixed workflow whose steps offer their own tools and no other
  (`_planner_steps`): the plan (`write_todos`, once), the reading handed to a
  collector subagent (`task`), then the writing (`inspect_ref`,
  `describe_components`, `submit_report`, more `task`); an accepted submit
  ends the run (its `Answer`, held by `AnswersThrough` and `CheckedAnswer`). The reader follows it from the chat turn that
  asked — there is no report screen — and takes it away as a PDF; it outlives
  the turn.
- **The collector** is the chat's reading role without a screen: the same
  reading tools, a hand-back of the answers it was given (`{results, note}`),
  nothing bound. It exists for context isolation - its describes, refusals
  and retries (measured: eight calls, 8k tokens for one hand-off) never
  enter the planner's context - and for parallel reads.

Not one run: a report is minutes and a dozen model calls where a turn is
seconds and six; on a free tier of fifteen calls a minute one run doing both
would block the next reader's turn.

## Layout

### Core

| Place | Holds |
|---|---|
| `app/core/llm.py` | The LLM models: `LlmModels` (lifespan, one LangChain chat model per `llm` row version), the wire formats (`GEMINI` → `ChatGoogleGenerativeAI`, `OPENAI_COMPATIBLE` → `ChatOpenAI`, `ANTHROPIC` → `ChatAnthropic`) and `is_provider_failure`. The only importer of a provider client (`langchain_google_genai`, `langchain_openai`, `openai`, `langchain_anthropic`, `anthropic`) |
| `app/core/tracing.py` | The Phoenix export (OpenTelemetry SDK + OTLP exporter, the project as a resource attribute, the bearer Phoenix auth reads), the LangChain instrumentor, `traced_llm` (the `llm_id` span metadata), `traced_prompt` (the `agent_prompt_id` and `agent_prompt_version` added beside it) and the agent's tracer. The only importer of `opentelemetry.sdk` / `opentelemetry.exporter` |

### Harness

| Place | Holds |
|---|---|
| `app/agent/harness/role.py` | What a role declares: `Answer` (its typed answer call and the check that takes or refuses it; `strategy`, the `ToolStrategy` it is bound as, its tool named by `name` and described by `description`), `Accepted` (an answer a check took: the run's `structured_response` and what the model is told), `Offer` (the names offered, or a workflow's `Steps`: every tool any step offers, and a function of the run's state naming the step's) and the harness's own tool names (`TASK_TOOL_NAME`, `TODOS_TOOL_NAME`) |
| `app/agent/harness/guards.py` | The guards every agent carries — `CallOrder` (a thread read back with each reply's tool answers in the order of its calls), `UniformAnswers` (every tool answer in the one shape; a `task` hands back its subagent's answers), `AnswersThrough` (a role with an answer must call every call, is asked again when it answers in words, and once this run's answer was refused is told so and refused every other call), `OfferedTools` (the same tools on every call - every tool the role ever offers - a step told its own as it begins, and a refusal for a call outside this state's offer), `TypedArguments` (a call its tool's JSON schema does not admit refused by path before the tool runs), `ClosingCall` (the last allowed call told it closes, and every call its reply makes refused but one read a run, so the run ends on an answer), `PromptStamp` (every model call stamped with the `agent_prompt` row and version whose rules it carries) and, innermost, `CheckedAnswer` (the answer held to its schema, its step's offer and its role's check: accepted, it is the run's `structured_response` and ends it; refused, in the one shape, with nothing else of the reply run), and the notes they add to the run (`CLOSING_NOTE`, `CLOSING_ANSWER_NOTE`, `ANSWER_STEP_NOTE`, `STEP_NOTE`, `ANSWER_REMINDER` - each a `HumanMessage` named `INSTRUCTION_NAME`) |
| `app/agent/harness/build.py` | The one constructor of an agent (`deep_agent`) and of a subagent (`subagent`): `create_deep_agent` with the role's `Answer` as its `response_format` (a `ToolStrategy`), an optional checkpointer, and `_guards` - `harness/guards.py`'s guards in their order around LangChain's `ModelCallLimitMiddleware` (`model_calls` + `ANSWER_RETRIES`, or + `WORDS_RETRIES` for a role that answers in words, ending the run gracefully), `CheckedAnswer` innermost. `recursion_limit` (the graph's backstop, derived from its node count), `settled_answer` reads the accepted answer off a graph update; `Checkpointer` (what a run's graph is persisted by) |
| `app/agent/harness/answer.py` | The one answer shape every tool answer takes (`answered`, `refused`, `dumps`, `of_text`), the `REFUSALS` registry every refusal code is a row of (rule://backend-agent-contract), and the hand-back gathering a `task` call opens (`handing_back`, `hand_back`) |

### Roles

| Place | Holds |
|---|---|
| `app/agent/roles/llm.py` | An `llm` row turned into its chat model (`chat_model`), and the one-shot `ask_llm` the admin test button uses |
| `app/agent/roles/prompt.py` | The system prompts: an `agent_prompt` row's rules, then what code appends — the answer's language, the catalog's index, the entities' index; the same for every turn (`system_prompt`). What one turn knows - today's date, earlier refs, the subject, a stopped question - is that turn's own message (`turn_context`). `check_rules` (the save-time vocabulary check) and `assembled_prompt` (the preview) |
| `app/agent/roles/chat.py` | One chat turn on its conversation's thread (`chat_thread`, the checkpointer): the deep agent, its stream (`custom` + `updates`), `request_report`, `show_screen` (the turn's `Answer`: its screen as typed elements in the same shape as `submit_report`, placed and streamed by its check, wrapped in the server's `_turn` Stack: first the answer's `title` - required by the schema, drawn as the `_title` Heading at `TITLE_LEVEL` 2, one below a report's headline - then the model's root, then a `_rule` Divider and the footnote (`Toolkit.footnote`, every result the turn read) when there is one; the ids in `SERVER_ELEMENT_IDS` are refused from the model; its words are the placed elements' `text` props in reading order from the root, `Screen.text`, so the title reads first) |
| `app/agent/roles/report.py` | The report agent: planner, collector subagent, `submit_report` (`ReportDesk.answer()`, the planner's `Answer` - the run ends on the report it accepted; measured, a planner told to stop still spent two more calls), the rate-limit retry |
| `app/agent/roles/runner.py` | `AgentRunner` — the lifespan's queue of reports: one at a time, progress written as it goes, one ending per run |
| `app/agent/roles/turns.py` | `TurnRunner` — the chat turns in flight as tasks of this process, past the request that started them; a stream is one subscription (`LiveTurn.follow`), replayed from the first piece, kept `TURN_RETAIN_SECONDS` past the end |

### Reads

| Place | Holds |
|---|---|
| `app/agent/reads/tool.py` | The tool declaration every tool module fills, and its one run: `Tool.run` / `Tool.page` as one GET on the agent API |
| `app/agent/reads/api.py` | `AgentApi` — the agent API reached in-process: every tool call is one GET on the app's own ASGI (`httpx.ASGITransport`) with the turn's bearer, under `API_V1_PREFIX`; `AgentApiError` is what a route answered instead of 200 (404 an id, 422 the arguments, anything else the tool failing) |
| `app/agent/reads/entity.py` | `EntityCatalog` — the query entities' declared tools found by endpoint and offered as four: `query_entity` (a page, or with `group_by` the ranking; each `where` condition routed to the parameter its column's role takes), `query_related` (from one row by id, the rows a declared edge reaches - the target entity's page), `entity_facets`, `describe_entities` (conditions with their glossary wording, operators and value sources; sort, groups, measures, the row's fields, the ranking's purpose, the edges with their targets); the prompt's entity index and the aliases a value source is named by |
| `app/agent/reads/executor.py` | The one runner of a tool: envelopes, memo, the inspect bound, `state_value` (what `/state/<ref>` holds, `query` included), and the model's answers of an envelope (`bound_answer`, `read_answer`) |
| `app/agent/reads/toolkit.py` | The declared tools as LangChain tools over one executor: refs (ref -> call id, `resume`d from the conversation's state), the answer for the model, the page for the screen, the subject (`next_subject`), `refused_subject` (a report's subject checked as a query is) |
| `app/agent/reads/store.py` | The Redis tool store: call, result and memo keys. The only place the `agent:v2:` namespace is spelled |
| `app/agent/reads/export.py` | `exported` — a bound page's whole result read again by its `query` - an entity's off one server-side cursor over its `Query` (the relation service's `QUERIES`, `EntityQueriesDep`), a route of its own through the agent API - into the `.xlsx` workbook `POST /library/chat/exports` streams |

### Screen

| Place | Holds |
|---|---|
| `app/agent/screen/spec.py` | The wire piece: `Patch` (one json-render patch, its `$state` bindings rebased onto the state) |
| `app/agent/screen/place.py` | `Screen` — the repairs an element gets on its way to a screen, and the whole spec a report stores; `ELEMENTS_SCHEMA` and `place_elements`, the one typed screen the chat's `show_screen` and the report's `submit_report` take, whole or refused |
| `app/agent/screen/composite.py` | A COMPOSITE catalog element expanded into primitive patches |
| `app/agent/screen/catalog.py` | The catalog in two halves: `catalog_index` (the prompt's line per component — code, kind, description, required prop names, accepts) and `describe_components` (the control tool answering the props, required props and slots of the codes asked for) |

### Memory

| Place | Holds |
|---|---|
| `app/agent/memory/state.py` | The conversation in the graph's state: `ConversationState` (`refs`, merged; `subject`, last write wins; `run_from`, where this run's messages begin), `ConversationMemory` (a toolkit resumed from the state as a run starts, its refs and subject written back before every model call and as it ends), `checkpoint_conninfo` (the app's database as psycopg names it - PostgreSQL or no saver) and `chat_thread` (a conversation's checkpointer thread, keyed by its asker as well as its id) |
| `app/agent/memory/checkpoint.py` | The lifespan's checkpointer I/O: `open_checkpointer` (`AsyncPostgresSaver` on its own `AsyncConnectionPool`, `search_path=agent_checkpoint`, `setup()`) and `close_checkpointer` |
| `app/agent/memory/transcript.py` | `file_exchange` — an ended turn filed in the reader's conversation (`agent_conversation` / `agent_message`), in a session of its own |

### Tools

| Place | Holds |
|---|---|
| `app/agent/tools/<domain>.py` | One module per domain, declaring `TOOLS` |

### Domain

| Place | Holds |
|---|---|
| `app/agent/domain.py` | `Domain` — what one data domain hands the generic layer (its entities, edges, tools, source calendar, the words its sentences claim by, the examples a small model copies), and `Fact` (a property only a read carrying it backs) |
| `app/agent/domains/library.py` | `LIBRARY` — the library's declaration: its query entities and their edges, its `library_*` tools, `claimed` off the language vocabulary, the loan measures, the branch-holding fact |
| `app/agent/registry.py` | `DOMAIN` — which domain the agent serves; the one line a second domain changes |

### Engine

| Place | Holds |
|---|---|
| `app/engine/query.py` | The query engine: `Entity` (a derived table's query contract, declared by exception over its model), `Query` (it compiled over a repository's bindings: page, count, ranking, facets, edge reads, streams), `RankRow`/`RankPage`, `EntityReads` |
| `app/engine/relations.py` | `Edge` and `edges_of` — a model's `relationship()`s read as the edges the agent API serves |
| `app/engine/glossary.py` | What every field name means (`LABELS`, `NOTES`, `VALUE_LABELS`) - written into the OpenAPI schema and the tools' schemas |

A turn is started by a router (`POST /library/chat`) and a report by the turn (`request_report`),
wired through `app/dependencies/`, or by the lifespan — nothing below them
imports `app.agent`. The agent framework (`langchain`, `langchain_core`,
`langgraph`, `deepagents`) is imported by `app/agent/` and `core/llm.py` alone.

## The Domain

The agent layer names no table. Everything it needs to know about the data it
serves is one `Domain` (`app/agent/domain.py`), declared by the domain in
`app/agent/domains/<domain>.py` and chosen in `app/agent/registry.py`:

- **entities and edges** — `schemas/<domain>/query.py`'s `ENTITIES` and `EDGES`;
  the agent API's routes and `EntityCatalog` are generated from them;
- **tools** — `agent/tools/<domain>.py`'s `TOOLS`, each the view of one route of
  `routers/agent_<domain>.py` under `Domain.api_prefix` (`/agent/<domain>`);
- **the words its sentences claim by** — `claimed` (a word and the conditions a
  result read with backs it by), `measures` (a word and the column a result
  must hold), `facts` (a property only a read carrying it backs): the screen's
  claim checks (`screen/place.py`) read these and nothing else;
- **the examples a small model copies** — the query tool's worked calls, one
  `where` list, one edge walked, the narrowings a partial page suggests: a
  description's examples are the domain's vocabulary, never the harness's;
- **measured entities** — whose numbers are measured on some rows only
  (`toolkit._measured` says the coverage), and **rank records** — a ranking's
  group key that opens a record;
- **the source calendar** — an export's "today" and its times.

The library is the domain today (`app/agent/domains/library.py` lists its
entities, edges and `library_*` tools). A second domain is a second
declaration and one line in the registry - never an edit of the harness, the
reads or the screen. A generic module that imports a domain's schemas or tools
directly is the coupling this removes.

## Tool Contract

A tool is declared, not discovered: its name, its input model, its **output
model** and how a model may see its result.

| Field | Meaning |
|---|---|
| `name` | `<domain>_<verb>_<noun>`, after its file (`library_search_titles` lives in `tools/library.py`). Underscores, not dots: a provider refuses a function name outside `[a-zA-Z0-9_-]` |
| `purpose` | One sentence of what the tool is for — **the only prose a declaration writes**. It names no tool and no `GET /` path: those are structure |
| `kind` | `search` · `rank` · `lookup` · `detail` — see Tool Kinds |
| `endpoint` | `GET /<prefix><path>` of the agent API route this tool is the view of — see Tools Are The Agent API |
| `filter_model` | The route's query parameters as one object — the router's own filter schema (`NoInput` when it takes none). The **path parameters** (`{library_title_id}`) are read off `endpoint`; `input_model()` is the two together, and with a bounded `limit`, `sort` and `order` it is the JSON Schema the model is given (`input_schema`) |
| `item_model` | The Pydantic model of one result row. This is what makes **bind** possible: the field paths a model binds to are known before the call runs |
| `paged` | Whether the route answers a page (`Page[...]`, a ranking) the tool asks for by `limit`, `sort` and `order` — or one object (a row's detail, a facets read), answered as a page of that one. The three composed details and the seventeen facets reads are `paged=False`; everything else pages |
| `summary_fields` | The fields of each item a model sees in a bound result's envelope (ids and display names), so a follow-up call rarely needs an inspect |
| `scope` | `global` (the rows are the same for every user — the derived tables) or `user`; decides the memo key |
| `sort_query` | The endpoint's own `<Domain>SortQuery` alias; its `Literal` is the `sort` enum the model may choose, with `order` (default `desc`) |
| `default_sort` | The sort asked for when the model names none and the endpoint's own order is not the answer's (`recorded_date desc`, `production_qty_kg desc`) |
| `sources` | `ValueSource(field, tool, value)` per exact filter: the tool whose rows' `value` fills `field`. Declared once as a module constant and shared by every tool that narrows by the field |
| `notes` | Facts a reader of the result must be told (a coverage caveat) |

Everything else the model reads is **generated** from the declaration, never
written per tool:

| Generated | From |
|---|---|
| `description()` | `purpose` + for a rank tool its row's fields and default order + `notes` |
| each `input_schema()` property's description | the glossary (`describe_name` — the same wording `describe_openapi` writes into the OpenAPI schema), the match kind read off the annotation (`list[...]` any-of, bare `str` fragment), the `ValueSource`, and for an enum of declared names (`group_by`, `sort`) each option's glossary label |
| the prompt's `## 조회 엔티티` section | one line per query entity (`EntityCatalog.index`: its search tool's `purpose` and its condition columns), and what search and rank mean there (`KIND_MEANINGS`) |
| each tool's `description()` | its `purpose`, its kind's meaning (`KIND_MEANINGS`: where the result goes, what the model sees of it), a rank row's shape, its `notes` - the tool explains itself whole, so the prompt lists no tool by name and no result model (a bound answer names its row's `fields`); measured, the prompt's own list repeated both, 815 characters a call |

A meaning missing from the model's view is fixed in the glossary (`LABELS`,
`NOTES`) — where the OpenAPI schema gets it too — not in a tool's prose.

An option list longer than `LABELLED_OPTIONS_MAX` (a query entity's 157
measurements as `sort` or `measure`) is offered as a plain string described
in words, not an enum: measured, gemini-3.1-flash-lite answered
`MALFORMED_FUNCTION_CALL` on the enum and the turn ended empty. `parse` still
holds the value to the same `Literal`. A turn that said, drew, bound and filed
nothing is `LlmUnavailableError` (`service_unavailable`), never a blank answer
filed as a success.

Every derived table the domain declares is a **query entity**
(`schemas/<domain>/query.py`'s `ENTITIES`, over `engine/query.py`): any
column a filter, a sort or a folded measure. Each declares its three tools —
one `search`, one `rank`, one facets `lookup` — which mirror its routes, and
**none is offered by name**: `EntityCatalog` finds them by endpoint and the
model calls `query_entity(entity, where, group_by?, measure?, …)`,
`entity_facets(entity)` and `describe_entities(entities)`. The prompt carries
one index line per entity (the search tool's `purpose` and `notes`, its
condition columns, its groups); the schemas are read on demand. Each
condition column carries the operator its role takes (`title~`,
`subject_code=`, `published_year=≥≤`, `copy_count≥≤`) and, when another entity's
rows fill it, that entity and field (`isbn=←title.isbn` on a holding):
measured on gemini-3.1-flash-lite, names alone had the model write `~` on a
select and `>=` on a year before the right call, and rank two entities apart
when one cross column joined them. A condition is
one `where` entry, `열 연산자 값` — `~` a fragment, `=` an exact value
(repeated for several), `>=`/`<=` a day bound, a number or a year/month bound
— and the catalog sorts it into the route's own parameter by the column's
role; one no column takes, or an operator its role does not take (a fragment
`~` on a select), is refused before the call runs with each condition's
reason - never guessed into another match. A time value is text of its
width - a year `YYYY`, a month `YYYYMM`, a day `YYYYMMDD` - and one of
another spelling is refused with an example (`record_month>=202501`), by the
catalog and again by the filter model's `where` (measured: `record_month>=01`
read no row and `>=1` every month, both silently). A day with `=` is that day both
ways; one condition sent as a bare string is a list of one; a `sort` written
with its direction (`recorded_date desc`) is the column and the order; a
`group_by` that is no group is refused with the groups there are and where a
name's ranking goes (its key, labelled) before the tool's own refusal would.
A value source names the call the model can make
(`query_entity(entity="title")`), never the entity's own tool.

`query_entity`'s description carries **worked calls** (`QUERY_DESCRIPTION`), and
a small model copies them: so each one is a call the catalog routes with no
problem (`test_every_worked_call_in_the_query_description_routes_without_a_problem`).
A tool reaches data through **the agent API**: `AgentApi` (`reads/api.py`)
runs one GET on the app's own ASGI with the turn's bearer (`TurnContext.token`
— the chat's `TokenDep`; a report mints its asker's token for the run's own
limit, `create_access_token(asker.id, RUN_TIMEOUT_SECONDS)`), so parallel tool
calls are parallel requests, each on a session the route opens. The agent API
is `routers/agent_<domain>.py`: per query entity its list, facets and rank
routes; per edge between two entities one related-rows route
(`EDGES` in `schemas/<domain>/query.py`, read off the models by
`engine/relations.py`); and any composed read a declared tool is the view of.
The routes read through `dependencies/entity.py`
(`ENTITY_READS`: each entity's four reads by slot and its row model;
`EDGE_READS`: each edge and its target's reads) and `services/<domain>/relation.py`
(`LibraryRelationService`: an edge walked from one row with `with_parent`). A route answers a 404 and the model is told
`tool_id_unknown`; a 422 and it is told `tool_arguments_invalid` with the
route's problems; anything else is `tool_failed`.

## One Answer Shape

Every answer a model reads from a tool - a data read, a control tool, a
harness tool, a refusal, a subagent's hand-back - is one JSON object of one
shape, built by `app/agent/harness/answer.py` and nowhere else:

```json
{"status": "ok" | "error", "tool": "<the name the model called>",
 "ref": "r3" | null, "result": {...} | null,
 "error": {"code": "...", "problems": ["..."], "options": ["..."]} | null}
```

- `status` is `ok` or `error`, never a third word; a queued report is `ok`
  with the run's own state in `result`.
- `ref` is set when the answer is filed and can be bound or inspected.
- `error.code` is a stable code; `problems` say what to change, one line
  each; `options` is what may be named instead (the tools offered, the
  entities there are) - the next call picks from it rather than guessing.
- `result` is the tool's own payload, by kind:

| Answer of | `result` |
|---|---|
| a bound read (`search`, `rank`) | `total`, `count`, `row_total` (a rank), `fields` (the row's field names - what a binding or a column may name), `summary` (the first rows' key fields) |
| a read handed to the model (`lookup`, `detail`, `inspect_ref`) | `total`, `items` (bounded), `truncated` |
| `describe_entities` / `describe_components` | `entities` / `components`, and `unknown` when a name had none |
| `request_report` | `agent_run_id`, `run_status` |
| `show_screen` | `elements` (how many the screen holds) |
| `submit_report` | `title`, `elements` |
| `write_todos` | `todos` |
| `task` (the collector's hand-back) | `results` - every answer the collector's own reads were given, in order - and `note`, its prose |

Measured before this held: eleven tools answered in seven shapes; a refusal
was `code` at the top, a queue `{"status": "queued"}`, a plan a sentence and
a collector's hand-back prose, from which the planner guessed which `ref`
held what - it named `r4` for `r3`'s rows, and bound a table's columns to
fields no row carried because the envelope never said what the fields were.
The body of a bound read is still never in the answer: it is in
`/state/<ref>` (`{"status", "call_id", "count", "total", "row_total"?,
"data": {"items", "total"}}`), which the screen binds.

How the shape is kept:

- The executor's envelope is its own record (span, step log); the model
  gets `bound_answer` or `read_answer` of it - a refused call's code and
  problems under `error` - never the envelope.
- `UniformAnswers` (in `harness/guards.py`, among `_guards`, so on every agent and subagent)
  wraps whatever a harness tool answered that is not yet the shape:
  `write_todos`'s sentence becomes `todos`, a failed message's text a
  `tool_failed` refusal, any other text `{"text": ...}`. The name is the
  call's - `task`'s message carries none.
- A `task` call opens a gathering (`handing_back`, a context variable);
  every answer with a `ref` the subagent is given under it is kept
  (`hand_back`), and the hand-back is `{"results": [...], "note": "<its
  last words>"}`. Each `task` call is its own asyncio task, so parallel
  collectors never mix; only `task` opens a gathering, so a subagent's own
  calls add to its task's.
- The agent rules (`agent_prompt` rows) say the shape: where a read's
  counts and fields are, how a refusal says what to change, what
  `request_report` answers and what `task` hands back.
- `check-backend-agent` refuses a module that builds a tool and returns
  `json.dumps(…)`: a hand-made answer would reach the model only as
  `UniformAnswers`' `{"text": …}`, its keys unread. The runtime wrap keeps a
  harness tool's prose readable; the gate keeps this app's tools in the shape.

## Tool Kinds

A question is composed the way a caller composes API calls: find the exact
value, rank or search with it, read one row if needed.

| Kind | Answers | Its result goes |
|---|---|---|
| `search` | a page of rows a screen lists (`library_search_*`) | bound into `/state/<ref>`; the model sees `bound_answer` |
| `rank` | sums and counts per group, `{key, label?, <numbers>}` (`library_rank_*`) — a ranking, a total, a chart | bound into `/state/<ref>`; the model sees `bound_answer` |
| `lookup` | the exact values a filter takes — a facet (`library_list_title_facets`; an entity's facets through `entity_facets`) | to the model, bounded (`read_answer`: ten items, a list over 40 values cut with its `<field>__total`); bound as well only when its rows are an entity's own (`Toolkit._drawn`) - a table may then draw the codes it found |
| `detail` | one object no entity row is — a row with its edges composed (`<domain>_get_*`; the library declares none) | to the model, bounded; an unknown id is refused `tool_id_unknown` |

An edge's rows are a `search` through `query_related`: the target entity's
page, read from one row of the source by its id (`library_list_<source>_<edge>`).
A read an entity answers in one `query_entity` call — a business by its
licence, a product's records, a code's products — has no tool of its own: one
way to ask a thing, and no id to fetch first. A `detail` stays for what no
row holds (several reads joined, or computed).

- A ranking, a sum or "per X" is a **rank** call, never arithmetic over a
  search page (one page is 50 rows of millions).
- A business is a **licence** (`license_no`, one factory): a rank groups by it
  and labels it with the name; a business name only narrows (`business_name`,
  a fragment). The rank schemas close `group_by` on a `Literal` that has no
  name, so grouping by one is a 422.
- An exact `list[str]` filter (`product_type_name`, `ingredient_material_name`,
  a year, an industry) takes only a value a call answered - a lookup's rows,
  or a bound result whose summary carries the field (a licence from a
  business search, an allergen name from its ranking's keys); its
  `ValueSource` says which, and the field's description tells the model.
- A **written wording** — an `agent_prompt` rule, a component description —
  speaks of a kind ("rank 툴"), never a declared tool's name: the tools the
  model is offered are the one list, each described by its declaration, and
  a name written in a row misses the next tool and dangles after a rename. `check_rules` refuses one
  on save and on activation (`agent_prompt_tool_named`), the component router
  on create and edit (`component_tool_named`).
- Only the offered `search` and `rank` tools' item fields go into the
  prompt's result models — an entity's row fields are `describe_entities`'
  answer.
- A closed vocabulary the screens word (`VALUE_LABELS`: `status`, a record's
  kind and verdict, a report kind) is indexed with its words
  (`status=ACTIVE(영업중)|CLOSED(폐업)`), and a condition written with the
  word (`status=영업 중`, `record_kind=회수`) is routed as its code; a word no
  code has is refused with the codes and their words as `options`.
- The agent reads every row: a flag whose declared default narrows (the
  safety record's `mapped`) is sent off unless a condition sets it
  (`_whole_flags`) - the screen's default is the screen's, stated in its
  filter, and nobody stated it in an answer.

## Tools Are The Agent API

Every GET route of `routers/agent_<domain>.py` is the `endpoint` of a tool in
`agent/tools/<domain>.py` — a route no tool calls is dead, and the router has
none (measured when this held: sixteen one-row routes and the list that set
them aside, served to nobody). The agent router is the declarations, route for
route: per query entity `GET /agent/<domain>/<entity>/`, `/facets` and `/rank`; per
declared edge `GET /agent/<domain>/<source>/{<source table>_id}/<edge>`; and the
composed reads a declared tool is the view of. Every tool's `endpoint` is under `/agent/` — the
screen's `/<domain>/*` routes are the screen's (the frontend calls them;
`check-backend-agent` holds the agent API's to the entities), and a tool
pointed at one is refused.
The tool **is** the route seen from the agent: the same inputs (path
parameters + filter fields = the handler's parameters less the injected
services and the page), the same sort alias, the same answer (`Page[X]` for a
list tool, `RankPage` for a rank, `X` for a `paged=False` read). Measured before this held: `has_events` sat in the
item report filter model, so the tool offered it, while the route took no such
parameter and no repository read it — a narrowing the model could ask for that
silently did nothing. Authentication is the route's: the tool carries the
turn's bearer, so a row the asker may not read is one the tool does not read
either. The domain's exceptions live
beside the domain's tools, never in the harness. A number the chat states is
then the query a caller can run, and a route the model cannot reach is a
decision. The agent API pages by the tool's own default and lets the export
read its window in one request (`AgentLimitQuery`, capped at `EXPORT_WINDOW`);
a route a tool declares as its `endpoint` counts as called in
`check-frontend-contract` — the chat is its caller. The screen's `/<domain>/*`
serves only what a screen calls: the entities no screen lists are the agent
API's alone (measured: 44 screen routes - every rank, and every list and facets
of an entity without a screen - had no caller once the tools moved).

A ranking grouped by anything but its year with no year condition
folds every year its rows hold; the agent's rank reads the first and last
of them beside the page (`RankPage.years`) and the answer names the
span (measured: "308만 kg" was 2016-2025 summed and read as one year's).

## Bind And Inspect, One Executor

| Mode | Started by | The model sees the data | Where the page goes |
|---|---|---|---|
| **bind** | a model's call of a `search` or `rank` tool, or of `query_entity` (which runs the entity's own) | no — the envelope: `ref`, `total`, `count`, a few `summary` rows | `/state/<ref>` — streamed to the chat as it lands, kept in the report's spec |
| **inspect** | `inspect_ref`, `entity_facets`, or a call of a `lookup` or `detail` tool | yes, bounded (bytes cap, `truncated: true`) | nowhere new |

- Refs are numbered per conversation (`r1`, `r2`, …), continuing across
  turns, so a ref a turn named is never reused by the next: the thread's
  state holds every ref the conversation named (`refs`, ref -> call id) and
  a turn's toolkit numbers after the highest.
- The model binds the page it never saw: `{"$state": "/<ref>/data/items"}`,
  `{"$state": "/<ref>/total"}`. A `/state` patch the model writes itself is
  dropped — only a tool result is state.
- Inspect only when the answer's words must state a value the summary lacks.
- A conversation has a subject: the conditions of its turns' bound calls
  that found rows (a read that found none is a dead end, not the subject),
  back to the last turn that did not continue it. `query_entity` takes a
  `continues`, declared in every turn - a call that continues no subject
  carries nothing - and never required: unsaid it is false, a new question
  (required, it cost refused model calls on first questions and new subjects
  alike); declared only once a subject was held, it changed the `tools` every
  replayed thinking block was made under (The Request Prefix); a turn continues when any of its calls says so (a
  lookup that finds the company the reader picked opens nothing new inside a
  question that continues - measured: such a lookup was sent
  `continues=false`), and a call that continues is run with each condition of
  the subject its entity takes and it did not set, and its answer says which
  (`carried`), and the footnote says them in the reader's words.
  The model decides only whether a question follows on - measured on a
  three-turn follow-up (a type, a name from the list, "거기서 제일 많이"),
  re-writing the conditions itself it dropped the type in three of four
  local runs. A ranking's own question (`group_by`, `measure`, `aggregate`)
  and number bounds (`where`) are never carried.
- Every mode authenticates before the memo is consulted: a memo hit must never
  answer a caller the tool would have refused.

## Tool Store (Redis)

| Key | Type | Lifetime |
|---|---|---|
| `agent:v2:call:{call_id}` | JSON — tool, args, mode, user, conversation, turn, status, count, total, error | 24h |
| `agent:v2:result:{call_id}` | the result JSON, one page | the call's |
| `agent:v2:memo:{scope}:{tool}:{args_hash}` | call id | 1h |

- `call_id` is a uuid4, and every read of a result checks the caller owns the
  call.
- `args_hash` is the sha256 of the arguments after the input model has
  normalised them (defaults filled, keys sorted).
- A memo is bounded by its hour: the derived tables rebuild nightly, so
  an hour-old answer to the same question is the same answer.
- Redis is speed, not correctness: when it is down the store keeps working
  in process memory. The turn span says `agent.store=memory`.
- What names a result in a conversation - its refs, and the subject a
  follow-up continues - is not here: it is the conversation's checkpointer
  thread (Conversation Memory). The bodies stay here, by call id, and never
  enter the graph's state - a ref is a name, a page is the screen's.

## The Request Prefix

Every model call of a run is sent **the same `tools` and the same `system`**,
and its messages are the last call's, appended to. A replayed thinking block
is accepted only while the `system`, the `tools` and every message before it
are as they were when it was made (Claude Sonnet 5.5, Opus 5.5, Fable 5.1),
and the prompt cache reads the same unchanged prefix - so a guard that
changes what a model may do says it in a message of the run and holds it by
refusing, never by editing the request. Measured before this held: a chat
turn's closing call cut to `show_screen` with a note appended to the system
prompt was refused ("the `system` prompt and the `tools` list both differ"),
and every later turn of that conversation with it; after, a six-call turn
and its follow-up ran over fourteen tools every call and the follow-up read
the whole first turn from the cache.

| What changes per run or step | Where it goes |
|---|---|
| today, the earlier refs, the subject, a stopped question | the turn's one input message, a block before the question (`turn_context`) |
| a workflow's step (`Steps`) | `STEP_NOTE` as the step begins; a call outside it refused |
| the answer step | `ANSWER_STEP_NOTE` once a run; any call but the answer refused |
| the closing call | `CLOSING_ANSWER_NOTE` / `CLOSING_NOTE` once a run; its calls refused but one read |
| a tool's schema | never - `continues` is declared in every turn |

- The notes are `HumanMessage`s named `INSTRUCTION_NAME`, added to the
  run's state by a `before_model` hook - never to one request alone, which
  the next request would not repeat.
- A thread is never rewritten: a stopped question stays as it was asked and
  the next turn's context names it. The one exception keeps what was sent:
  `CallOrder` puts a reloaded thread's tool answers back in their calls'
  order, because the checkpointer keeps parallel answers in the order they
  finished and the run sent them in the order of the calls.
- A retry is a call of the run, not a second request inside one call: the
  in-call retry sent a history the next call did not carry.
- The graph's `recursion_limit` is derived (`recursion_limit`: every node
  once per call the run may make, and a pass more), so the call limit is the
  one that bites whatever hooks the guards add.
- Held by `tests/agent/harness/test_prefix.py`: a recorded run through a
  refused answer, a step change, a closing call and a second turn on the
  same thread sends one `tools`, one `system`, each history a prefix of the
  next.

## LLM Models

- The model is a **database row**, not settings: the `llm` table (admin screen
  `/llm`) holds the wire format (`provider`: `GEMINI`, `OPENAI_COMPATIBLE` or
  `ANTHROPIC`), base URL, model, token, timeout, the thinking switch, the
  reasoning effort and the output cap, and
  exactly one row is active. `LlmModels` (lifespan, `app.state.llm_models`)
  caches one chat model per row version, so an edit takes effect on the next
  turn without a restart; the chat and the report runner share it. Another
  wire format is another branch in `core/llm.py`, not a second provider import
  elsewhere.
- An `ANTHROPIC` row's token is a Claude Console API key. A Claude Free, Pro
  or Max subscription's OAuth token is not a key this backend may hold or
  send: Anthropic's terms reserve those credentials for its own applications
  and forbid a developer's product storing or routing them
  (code.claude.com/docs/en/legal-and-compliance, "Authentication and
  credential use").
- No active row is `LlmUnavailableError` (reason `unconfigured`) and a
  provider's own failure (`is_provider_failure`) is reason `unreachable`: both
  are `service_unavailable`, as a 503, as the chat stream's `error` event, or
  as a report's `error_code`.
- The thinking switch is sent only when set: Gemini's `thinking_budget`
  (`OFF` → 0), an OpenAI-compatible server's `chat_template_kwargs.enable_thinking`
  (a hosted OpenAI refuses the key), Claude's `thinking` (`ON` → `adaptive`,
  `OFF` → `disabled`).
- `reasoning_effort` (`DEFAULT`, `LOW`, `MEDIUM`, `HIGH`) and
  `max_output_tokens` are sent only when set, in each client's own field:
  Claude's `output_config.effort` and `max_tokens`, Gemini's `thinking_level`
  and `max_output_tokens`, an OpenAI-compatible server's `reasoning_effort`
  and `max_tokens`. Gemini takes a level or a budget, not both: an effort is
  the level of a model that thinks, and `OFF` stays a zero budget. The scale
  stops at `HIGH` because Claude Sonnet 5.5 takes `between_tools` only up to
  it.
- An `ANTHROPIC` row is a `ClaudeChat` (`core/llm.py`), which learns the two
  settings current Claude models refuse with a documented 400
  (platform.claude.com): a forced `tool_choice` (`any`/`tool` - Opus 5.5,
  Sonnet 5.5, Fable 5.1, Mythos 5.1) is sent again as `auto`, and `disabled`
  thinking (Sonnet 5.5) as `between_tools`. The first refusal is remembered
  per row version, so a model is refused once per edit; any other 400 is
  raised. Where LangChain itself refuses `disabled` before sending
  (Sonnet 5.5, Fable 5), `between_tools` is set at construction. Without the
  forced call the harness's reminder (`AnswersThrough`) holds a reply of
  words, as for a provider that ignores the choice. A replayed thinking block
  whose earlier history changed is refused too (`CLAUDE_STALE_THINKING`, the
  refusal naming the first stale message); that request is sent once more
  with the thinking blocks dropped from that message on - the documented
  repair, the same under `adaptive` and `between_tools`, no beta header. The
  harness keeps the prefix fixed (The Request Prefix), so this is for what it
  cannot keep: a summary folding old messages, a thread written before it.
- A report waits out a provider's rate limit (`ModelRetryMiddleware` on
  `ModelRateLimitError`: 10s, 20s, 40s, 60s, 60s); the chat does not wait.
  Measured on gemini-2.5-flash's free tier: the fifth call of a report was
  refused (5 per minute), and the daily limit was 20.

## LLM Registration

A row of `llm` is registered one way, so the list says which model each row is
and a switch can only land on a row that can answer. Measured before: codes
`omlx-qwen`, `gemini-flash`, `claude-sonnet` (Sonnet 4.6, no version in the
name) and `claude-sonnet-5-5` side by side, an operator keyed the 5.5 row and
switched on the 4.6 one, and every turn failed - the test button answered 500
(`TypeError` from the SDK: no key) rather than the reason.

- **The code is derived from the model** (`LlmBase.code_follows_model`,
  `app/schemas/llm.py`). A hosted wire format (`HOSTED_WIRE_FORMATS`: `GEMINI`,
  `ANTHROPIC`) is one public model id, so its code is that id's slug
  (`LlmBase.model_slug`: lower case, every other run of characters one `-`):
  `claude-sonnet-5-5`, `gemini-3.1-flash-lite` → `gemini-3-1-flash-lite`. An
  `OPENAI_COMPATIBLE` row prefixes where it is served, because one model may be
  served twice: `omlx-qwen3-6-35b-a3b-5bit`. Refused as 422
  `llm_code_not_derived`.
- **`code`, `provider` and `model` are the row's identity.** `LlmUpdateRequest`
  has none of them; another model is another row, registered beside it.
- **A hosted row is never active without its key.** Creating it active,
  switching it on, or clearing the key of an active one is refused whole (422
  `llm_token_required`, the write rolled back). A self-served row may run
  keyless (oMLX takes none). A keyless hosted row asked anyway (the test
  button) is `LlmUnavailableError("unconfigured")` - 503, never the SDK's 500.
- **A model reaches every environment through a seed revision**, one model per
  revision, named `<rev>_seed_<code with _>_llm.py` (508 is the shape): module
  constants `CODE`, `PROVIDER`, `MODEL`; the row written `"active": False` with
  no `api_token` key; skipped when its code exists; `downgrade()` deletes by
  its `created_by`. The key is set per environment (`PATCH /llm/{id}`), the
  switch is the operator's.
- **Whether the model answers is checked by hand**: the operator presses the
  row's connection test after setting the key and before switching it on. No
  request file or test calls a real model (rule://backend-api-http, "A Model
  Call Is Checked By Hand").
- A rename is a revision over `sa.table("llm")` that touches only rows its seed
  made (`created_by`) on the model it gave them, and leaves a taken code alone
  (509).

## Conversations

- A chat conversation is **the reader's, and durable**: every turn that ended -
  answered or failed - is filed as two `agent_message` rows (the question; the
  screen's words, its screen **with the data it binds**, the report it started,
  or the failure's `error_code`) under an `agent_conversation` named by the
  client's `conversation_id` and titled by its first question. A reopened
  conversation draws what it drew then, whatever the tables or the tool
  store's expired refs hold now. A turn the reader stopped is filed too: its
  question and an answer whose `error_code` is `agent_turn_stopped`
  (`TURN_STOPPED_CODE`), drawn on reload as the question and "중지됨" - a
  shutdown's cancellation is no stop and files nothing.
  The conversation is a row from its **first question**, not its first
  answer (`open_conversation`, before the turn starts): the turn runs past
  the request, and a reload must find the conversation listed with the turn
  beside it. Every turn's start touches the row, so a running conversation
  heads the history. Each row
  of the list carries the conversation's **activity** (`AgentChatActivity`, a
  nested model, not a row read): the turn running on it now (its id,
  question and `started_at` - not filed until it ends), whether a report of it is at work,
  and `settled_at`, the latest of its last filed turn and its reports'
  endings - what the screen's dots are drawn against.
- The rows are the **screen's** record; the agent's memory is the
  conversation's **checkpointer thread** (LangGraph's own persistence,
  `AsyncPostgresSaver` in the `agent_checkpoint` schema - revision 417
  creates the schema, the library's `setup()` its tables at startup). The
  thread id is `chat:{user_id}:{conversation_id}` (`chat_thread`):
  keyed by the asker, so a guessed conversation id opens a thread of its own,
  never another reader's. A turn sends one message - its context block, then
  its question (`_question`); the thread holds
  every earlier message, the refs the conversation named and the subject it
  is on (`ConversationState`, kept by `ConversationMemory`), and deepagents'
  `SummarizationMiddleware` keeps its length (a cut tool call is patched by
  its `PatchToolCallsMiddleware`). A run that never ended - stopped or
  failed, the graph left with a step still to take (`aget_state(...).next`) -
  leaves its question in the thread as it was asked; the next turn's context
  names it (`STOPPED_NOTE`, `_stopped`: the last question that is no harness
  note), so the model reads it as stopped, not as one still to answer, and a
  follow-up ("그럼 …만") still inherits its subject and conditions. The
  context still lists the refs the thread
  holds (read off `checkpointer.aget_tuple` before the graph is built): a
  summary may fold the messages that bound them, and `show_screen` binds by
  ref. `run_turn` ends with `TurnSettled` — its text and `Screen.spec(state)`
  — for the router to file (`file_exchange`).
- No process-memory saver in the app (`MemorySaver`/`InMemorySaver` refused,
  `check-backend-agent`); a database that is no PostgreSQL fails the startup
  (`checkpoint_conninfo`). The suite hands the app an `InMemorySaver` of its
  own (`tests/conftest.py`), which the gate does not read.
- Every read is the reader's own (`created_by`); another reader's id — to
  read, delete or continue — is not found: the turn asks
  (`get_conversation_by_conversation_id`) before it runs, since it could not
  be filed. `GET/DELETE /library/chat/conversations[/{id}]` serve the screen's
  history, and `GET /library/chat/conversations/by-key/{conversation_key}` the
  list's row (`conversation`, `activity`) of one conversation by the chat
  URL's `?c=` - a link to a conversation past the history's first page opens
  it, and a key nobody started (or another reader's) is a 404 the screen
  draws as not found; a delete deletes the thread too (`adelete_thread`, by the router -
  a service imports no `app.agent`), so the id asked again starts fresh.

## Agent Prompts

- The **written half** of each agent's prompt is a database row: `agent_prompt`
  (admin screen `/agent`), one `active` wording per code. `AGENT` is the
  common half every role's prompt opens with (`composed`): what the agent is,
  how it reads, how it reads a tool's answer. `CHAT`, `REPORT` and
  `COLLECTOR` are the role halves, each only what that role does differently
  - the chat its answer and screen, the collector its hand-back, the report
  its submission. Measured before the split: the chat and collector rows
  carried the reading rules word for word, and three revisions edited them in
  two places each. A turn and a report read the active rows as they start, so
  a saved edit is what the next one is told. The generated half — today, the
  catalog's index, the entities' index, earlier refs — stays in
  `app/agent/roles/prompt.py`: it follows the declarations and the tables, and a
  person retyping it is how it drifts. No `*_RULES` constant lives in `app/`
  (`check-backend-agent`); the seed revision carries the first wordings.
- An edit here never passes `make verify`, so the **save is the gate**:
  create, edit and preview run `check_rules` — a tool name nothing declares
  (`agent_prompt_unknown_tool`), a `$state` path a bound result does not hold
  (`agent_prompt_state_path`), a chart key no item model has
  (`agent_prompt_chart_key`), a declared tool or a catalog code named at all
  (`agent_prompt_tool_named`, `agent_prompt_component_named`), each a 422.
  `check-backend-agent` reads every row, active or not, with the same
  vocabulary, and the active ones for a catalog code.
- **Each description lives with what it describes.** How a component is used
  (which result it takes, which chart for which question, a share over
  `row_total`) is its `component.description` — the prompt indexes the
  catalog by it, and the schema follows through `describe_components` for the
  codes a screen uses. How a tool is called is its declaration (`purpose`,
  `KIND_MEANINGS`, the `where` sentence). A wording keeps what neither can
  say: the answer's form, the domain's facts, when to hand off a report — a
  second copy of a component's or a tool's usage is one no edit of the row
  reaches.
- A new wording is a **new row**; going back is marking the old one active,
  which clears the agent's other in the same transaction. No active row is
  `AgentPromptMissingError` — `service_unavailable`, as for no model.
- Every model call carries `metadata.agent_prompt_id` and
  `metadata.agent_prompt_version` (`PromptStamp`, per call — a report's planner
  and collector are two rows in one run). The row's log
  (`GET /agent/{id}/calls`) reads them back; the version column is how an
  edit's effect is read off it. `POST /agent/{id}/preview` is the exercise
  verb: the whole system prompt the agent would be given now, a draft's
  included.

## Tracing (Phoenix)

- The export is the OpenTelemetry SDK with an OTLP/HTTP exporter, the project
  as the `openinference.project.name` resource attribute and Phoenix's bearer
  — not `phoenix.otel.register`. The provider is private to the app: the agent
  takes its tracer from `app.state.tracer_provider`, a no-op one when None.
- OpenInference's **LangChain** instrumentor spans the graph, its tools, the
  subagent and every model call, whichever wire format; it is instrumented in
  the lifespan and uninstrumented at shutdown.
- Every model call is opened under `traced_llm(llm_id)` (`using_metadata`),
  which is how the row's call log (`GET /llm/{id}/calls`) finds its own LLM
  spans in Phoenix.
- A turn is one AGENT span `agent.turn`, a report one AGENT span
  `agent.report`; every tool run is a TOOL span carrying `agent.tool.mode`,
  `agent.ref`, `agent.call_id`, `agent.memo_hit`, and the envelope — **never
  the result body**, which is in Redis under the `call_id` the span names.
- **The conversation is the Phoenix session.** Both roots carry `session.id` =
  the chat conversation id - the `?c=` of the chat URL - a report's too (the
  conversation that asked for it; `agent.agent_run_id` names the run), so
  `GET /v1/sessions/<conversation id>` is every turn and report of one chat.
  A turn's graph run names it too (`metadata.session_id`): the LangChain
  instrumentor stamps every graph, model and tool span with `session.id` off
  the run's metadata, LangGraph copies the checkpointer's `thread_id` there,
  and Phoenix files a trace under its spans' session - measured, turns landed
  in `chat:<user>:<conversation>` and the chat URL found none. Held by
  `test_every_span_of_a_turn_is_filed_under_the_conversation`.
  A **trace** is one request - one turn, one report - and so a conversation
  is many traces: a trace id cannot be the conversation id, and a turn's own
  trace id is random as OpenTelemetry makes it. `make agent-trace c=<id or chat
  URL>` prints the session's traces as the flow (skill://agent-trace).
- The executor's span of a declared tool is parented to the root, not to the
  LangChain instrumentor's span of the call the model made (those spans are
  not the current context while a tool runs); `agent-trace` places it under
  the framework TOOL span whose time holds it.
- Tracing is off under `ENV=test`; tests read spans from an in-memory exporter.

## The Turn On The Wire

`POST /library/chat` takes `{conversation_id, message}` and streams SSE events —
started on `TurnRunner` (`roles/turns.py`) and streamed as one subscription:
`turn` (its id, and `duration_ms` - how long it has run as this subscription
takes it up) first, then each written by a tool (the graph's `custom`
stream): `patch` (one RFC 6902 json-render patch — a tool's `/state/<ref>`
page, or an element `show_screen` placed), `run` (the turn handed a report
off; `agent_run_id` to follow), `step` (`TurnStep`, said when it changes:
what a model call turned to as it ended - `reading` a read, `answering` the
catalog or words alone, `revising` a screen `show_screen` refused; read off
the graph's `updates`, never a tool name or result - the reader's progress
line between patches), then one `end` carrying the screen's words -
the transcript's text - or `error` with a code. `GET /library/chat/turns/{turn_key}`
takes a running turn up again from its first event - a turn already done is
`not_found`, since it was filed before it ended - and `DELETE` stops it (files
the question and a stopped answer, Conversations, then says `error`
`agent_turn_stopped` to every subscriber); the registry is process memory, kept `TURN_RETAIN_SECONDS` past the
end for subscribers already reading, and a conversation already answering refuses a second turn
(`agent_turn_running`). The model's own text is not the answer and never
reaches the wire (measured: words written before the call were said again in
it, and the reader read the line twice); the words to the reader are a Text
element of the screen, so a greeting is a screen of one element and a failed
turn is drawn as an Alert of one. A screen is placed whole or refused
(`place_elements`, rule://backend-agent-contract clause 3); each element goes
through the repairs below, each from a measured failure:

- An element whose `type` the enabled catalog lacks is refused - it would
  render as a blank. A COMPOSITE element is expanded into primitives.
- A PRIMITIVE element is held to its row's `props_schema`: an undeclared prop
  is dropped, and an element missing a required prop or giving one a value of
  the wrong kind is refused (`show_screen` and `submit_report` answer `screen_invalid` with
  each element and why, and place nothing). A `$state` binding fits
  any value. Replayed over every screen stored before this held: 8 of 455
  primitive elements were refused, each missing a required prop. A refused
  element is unlisted by every parent naming it - the one placed before is
  written again without the id, one placed after lands without it (measured:
  a refused KeyValue left its Stack naming a child nothing placed). The
  catalog's index names a required prop one level into a list of objects
  (`items[].label`), because told `items` alone the model wrote each as
  `key`/`value`. A binding is held to the state the turn has: a `$state` path
  a held ref does not resolve, or a Table column whose `key` is no field of
  the rows it binds, is refused with what the ref holds (measured on a
  report: a Table over a ranking named `business_name` and `count`, and the
  reader got twenty empty rows). A ref an earlier turn bound is recalled into
  the turn's state before the screen is judged (`Toolkit.recall`), because a
  screen is drawn over its own turn's state: measured on a conversation whose
  last turn inspected `r7` from two turns before and bound it, the message was
  filed with `state: {}` and its KeyValue read "—". A ref the state still
  lacks - expired, or never filed - is refused. A prop its row marks `readOnly` - a Table's `rows` and
  `total`, a chart's `data`, a Metric's `value`, a Progress's `value` and
  `max` - is a tool result's alone: written as anything but a `$state`
  binding it is refused (`_written`), and the catalog index names those
  props `bound` so the model knows before it writes (measured: a table of
  three types with descriptions no tool answered, and a report's Metrics
  typed as numbers, one copied from the wrong ref). A Table whose `rows` bind
  `/<ref>/data/items` is told the whole it is a page of - `total` bound to
  `/<ref>/total` and `query` to `/<ref>/query`, each when the row declares
  it and the model set none - and both renderers print "표시 20행 / 전체
  39,325건" (measured: a report of "every product" drew twenty rows as if
  they were all). `query` is the request the page is one page of (`{tool,
  arguments}`, the executor's `_query`, set on every list call's state, with
  `record` - the entity each row is - when the rows are an entity's own: its
  list or an edge to it, never a ranking; the chat's Table opens a row of an
  entity with a screen at that screen's `?detail=<id>`, and sends the export
  `tool` and `arguments` alone); the
  chat's Table offers the whole as an Excel workbook read again by it -
  `POST /library/chat/exports` (`app/agent/reads/export.py`) reads the tool's rows
  - an entity's search, ranking or edge as one query off a server-side cursor
  over the repository's own `Query` (`QUERIES` by model, `EntityQueriesDep`; `stream`/`stream_groups`/
  `stream_related`), a route that is no entity's through its agent API pages -
  5,000 at a time into one `.xlsx` sheet (xlsxwriter,
  constant memory): the glossary's labels as a frozen, filtered header, the
  screen's words for coded values (`VALUE_LABELS`), identifiers as text, days as
  dates, numbers as numbers, the id/version/audit columns and the entity's
  `hidden` left out, a Korean file name off the entity's own name. It refuses a
  request naming no list tool or arguments the tool refuses with 422 before the
  first byte. Measured on the first CSV files: a 14-digit registry number showed as
  `2.01403E+12` and a zero-padded code lost its leading zero. Measured with windows of
  5,000 by OFFSET: one year's 1,339,848 rows sorted the whole again per window,
  1 s a window at the start and 3 s at row 440,000 (a ranking's 6 s), and the
  file was twenty minutes off; a closed tab read on, since an xlsx sends
  nothing before its last row - so each window first asks whether the reader
  is still there (`Reader.stopped`, the request's `is_disconnected`).
- Prose that spells a database name is refused with the words to write instead
  (`_named`, `EntityCatalog.reader_words`): a snake_case glossary name, a
  compound entity name, or a code the screens word (`CODE_WORDS`, four letters
  or more: a status code → its screen word) in any props
  value but a field-naming one (`key`, `xKey`, …, `query`) or a binding; and a
  condition written as a call writes it (`status=ACTIVE`, `published_year>=2020`)
  is refused whole (measured on the earlier domain: an entity's table name and
  a column name in parentheses in printed reports; "(status=ACTIVE)" and a
  raw code in chat answers).
- A chart whose `title` is the text of the Heading right before it in the same
  `children` loses the title (`_untitled_under_headings`; measured: "상위 10개
  항목 수" printed twice, one line under the other). A donut keeps at most six
  slices, the rest summed as 기타, on the screen and in the PDF alike (`folded`,
  `chart.ts`).
- A child written inline as a whole element is placed as `<parent>-<n>` and
  the parent names that id (measured on gemini-3.1-flash-lite: a Stack of
  inline children drew empty).
- A `/root` naming no placed element, or naming an element another names as
  its child, is settled on the one top element, when there is exactly one
  (`_settled_root`); a slotless primitive's `children` are dropped before the
  tree is checked (`_childless`) - it draws none. Measured on oMLX Qwen3.6-35B
  (a measured turn): a Table naming a child never sent, wrapped by a
  Stack while `root` named the Table, was refused three times, 12-45 s a try.
- An element no parent's `children` names, and that is not the root, is
  hung under the root in the order it was sent (`_adopted`; a root that is no
  container gets a column Stack around it); a second element under a used id
  is placed under `<id>-2` and hung the same way, the same element sent twice
  is one. Only when the root is no element is an unnamed element refused
  (`_incomplete`): it would never be drawn.
- A Table over a page gets `total` and `query` bound to its ref even when
  the model wrote them by hand (`_whole_told`).
- A Table's `columns[].key` and a chart's or list's row keys (`xKey`, `yKey`,
  `nameKey`, `valueKey`, `textKey`) must be fields of the rows it binds, or
  it is refused with the fields the rows have (`_unkeyed`). A component that
  declares `textKey` (List) over rows of fields - bound or written - names
  one, or it is refused with the fields (`_untexted`): with none, each row was
  printed as raw JSON (`{"label": …}`).
- The chat's prose is held to what it read (`_unread_claims`, `claims=True`;
  a report interprets and passes `claims=False`): a count past a page (51) up to
  seven digits must be a number some result holds - a total, a group's count, a
  count the answer's `breakdown` gave (kept in the state), or the sum or
  difference of two; a status, verdict or record kind
  (the domain's `claimed` words - the library's `영어`, `한국어` claim a
  `language_code` - each as a word of its own) a condition some result
  was read with or a group it holds - unless the sentence puts it out of the
  claim (`관계없이`, `포함`); a `YYYY년` in some result's conditions or rows,
  or between a result's lower period bound and today.
  Each such problem opens with `UNREAD_CLAIM`, and a refusal of those alone
  does not put the run in its answer step - the fix may be a read. A year
  bound of a result the screen binds (`report_year>=2020`, a month, a day
  bound but the server's today) is said in its prose, and the refusal names
  the words (a day bound as `'YYYY-MM-DD 이후'처럼`). **No check demands what
  another refuses**: a day, a month (dashed, dotted, slashed or `YYYYMM`) and
  a bare year with no counter after it (a `YYYY~YYYY` range) are periods,
  never counts (`DATE`, `COUNTERS`) - a day was refused as a count of its
  year while the period check asked for the year back, until the turn ended
  unanswered; held by
  `test_a_screen_saying_its_period_is_never_refused_by_the_count_check`.
  A `상위 N` / `top N` is one of the row counts the screen's bound results
  draw (`_ranked`) - "상위 5건" over a fourteen-row table is refused with the
  count it draws - and how many rows a result drew is a number it holds, so the
  rewrite the refusal asks for (`상위 60`) is never then refused as a count.
  The property is general and tested as one: applying every refusal's hint as
  written, over the period, count, year and top-N families together, leaves
  nothing refused within a round per family and brings back no settled family
  (`test_every_claim_hint_applied_as_written_leaves_nothing_refused`; a new
  claim family adds its hint to that test's `_applied`).
  A screen that read nothing is not held.
- Model calls are capped by `ModelCallLimitMiddleware` (6 for a turn: a
  lookup, two data steps, an inspect, the closing call, one spare); the
  turn ends with what was written, and the limit's own closing message is not
  the model's prose, so it never reaches the reader. The graph's
  `recursion_limit` is a backstop derived from the graph (The Request Prefix).
- The last allowed call is the **closing call** (`ClosingCall`): before it the
  run is told it closes - `CLOSING_ANSWER_NOTE` when the step offers the
  role's answer (`show_screen` for the chat, `submit_report` for the planner,
  rule://backend-agent-contract clause 4), `CLOSING_NOTE` for a role with no
  answer (the collector) or a step that does not offer it - and every call its
  reply makes is refused (`CLOSING_REFUSAL`); the answer is no tool-node call,
  so it alone goes through. The tools are still the run's tools: measured on
  Claude Sonnet 5.5, cutting them to the answer was refused by the API, and
  oMLX Qwen3.6-35B, offered all of them with the note, still closed on
  `show_screen`. Measured before: a lookup that took four searches spent its
  fifth call on one more, and the reader got a blank bubble over four bound
  results.
  The closing call gives its place to one ordinary call when the run's last
  reads were all refused or found no row - a describe or a facets lookup in
  between, which binds and refuses nothing, is passed over (a role with an
  answer only): the call after it closes. And once a run, a closing reply
  of reads alone has them run (`CLOSING_READ_KEY`, answer step or not) and
  the next call closes over their result: measured, the closing call's read
  was the one that answered the question (a company's records, the ranking
  a chart needed); measured on oMLX Qwen3.6-35B before it ran, four closing
  calls sent one dropped read eight times before the turn ended unanswered.
  The answer is never cut off by the exploring budget: a role with an answer
  has `ANSWER_RETRIES` (3) calls past `model_calls`, each one closing - a
  refused screen sent again fixed, a refused read answered by the answer -
  and a role that answers in words `WORDS_RETRIES` (1); each is a call of
  the run, in its history, never a second request inside one call. Nothing
  is answered in its place (measured on oMLX Qwen3.6-35B-A3B,
  which does not hold `tool_choice`: three turns of one follow-up each ended
  on a screen the closing call sent and `show_screen` refused, with no call
  left to send it fixed). A turn
  whose answer was never accepted but that bound rows shows the newest of
  them as read (`_unanswered_screen`: "읽은 결과", a line saying the answer
  was not finished with the result's conditions in the reader's words, a
  Table of the fields its envelope showed - `Toolkit.last_drawn` - under the
  server's title and footnote), filed as its answer. One whose answer was
  never accepted, that read no row and filed no report is
  `agent_answer_missing` (`AgentAnswerMissingError`), filed and streamed as
  that error, never a blank filed as a success (measured: a turn whose last
  `show_screen` was refused at the limit was filed as an empty answer).
- A closed tab loses the subscription, not the turn: it ends and files itself.
  The reader's stop (`DELETE /library/chat/turns/{turn_key}`) cancels it and files
  the question with a stopped answer; a server restart loses every live turn (the registry is process
  memory, as the report queue is) and a subscriber reads the closed stream -
  neither `end` nor `error`, or broken off - as `network_error`
  (the chat screen's hook), so a restart never leaves a silent bubble. The dev proxy
  passes a broken-off upstream through (`vite.config.ts`): without it, a
  reload left the browser's request pending for minutes.
- A chat turn retries a provider's refusal twice (`PROVIDER_RETRIES`): after
  2s, then after 20s - a momentary outage (`ModelAPIError`, 5xx) is past by
  the first, a rate limit (`ModelRateLimitError`, 429, no `ModelAPIError`) by
  the second, the window the free tier names. One middleware, because
  LangChain refuses two of one class. The report agents wait out five
  (`RATE_LIMIT_*`). Measured: a 503 on the second call of a turn lost the
  turn; a 429 "retry in 18s" on its first gave the reader a failure bubble
  where twenty seconds later the same turn answers.
- A call to a tool the agent was not offered is refused with the tools there
  are (`offered`), so the next call is the right one: measured, a bare
  refusal cost a second call to find `query_entity`.
- A rank result is a `RankPage`: `total` is its group count and `row_total`
  the rows every group folded - the whole a share is taken of, repeated in
  the state beside `total` and bound as `/<ref>/row_total`. Measured before it: "전체 기록 중 한 판정의 비율"
  bound its whole to the rank's `total` and read 4.
- A refused call says why, field by field (`problems`): the validation
  message, and for a field whose value comes from another tool's result,
  which tool and which field (`ValueSource`), named as the model calls it
  (`query_entity(entity="title")` for an entity's own tool). Measured: a
  model handed a path id a licence number, read a bare code, and tried the same
  call again.
- A call to a tool the agent was not offered — `task` or a filesystem tool a
  model names from memory — is answered `tool_not_offered` and never runs
  (measured before the refusal: `task` started the unguarded general-purpose
  subagent).
- `request_report` takes `{question, subject}`: the subject is what the
  report is about as a `query_entity` call states it (`{entity, where}`),
  checked by the same `EntityCatalog.route` before anything is filed
  (`Toolkit.refused_subject`), stored on the run (`agent_run.subject`) and
  handed to the planner as one JSON ask `{question, subject}`. Measured: a
  report asked after one on a single subject lost that subject in the rewritten
  question and counted the country. A missing subject is refused like a bad
  one - the schema's `required` binds the model, not the framework.
- A turn files at most one report: the tool refuses a second filed ask
  `agent_report_filed`; a refused ask files nothing and does not count, so
  the model corrects the subject and asks again. The mark is set before the
  first await, so two calls in one reply cannot both file.
- The prompt carries today's date - Seoul's (`today_kst`, the publishers'
  calendar, whatever zone the process runs in): a model knows the year it
  was trained in, and read "최근 3년" as 2022-2024 in 2026. A day after today
  is the source's typo: a newest-first page (a `*_date` order, desc - the
  call's, the tool's default or the entity's) that opens on one is read
  again bounded to today (`Toolkit._until_today`), the footnote counts the
  rows it left out, and the bound is no condition of the subject. The
  report table's own typos are NULL by the derive (rule://backend-ledger, a
  day no record can have), so there this is a backstop. A
  ranking's `years` are the first and last a reader can believe
  (`believable_span`, 1900 to today's year).

## Background Reports

| Piece | Holds |
|---|---|
| `agent_run` | One report: `question`, `status` (`QUEUED` → `RUNNING` → `SUCCEEDED` / `FAILED` / `STOPPED` / `INTERRUPTED`), `todos` (the plan as last written), `title`, `report_spec` (the json-render spec **with the data it binds** — the whole report, its prose as `Heading`/`Text` elements), the ending's `error_code` |
| `agent_step` | What the run did, in order: `TOOL` (a declared tool's call and its `ref · total` or refusal code) and `TASK` (a hand-off to the collector) |
| `AgentRunner` | The lifespan's queue: one report at a time, a 600s limit, progress written between graph updates |
| `/library/chat/reports/{id}` | The chat's card reads the run and its steps (`GET`, polled while it works) and stops it (`PATCH {"status": "STOPPED"}`). No list, request or delete: a report is asked for in the chat, and nothing but the chat opens one |

- The collector is registered under the name `general-purpose`: deepagents
  adds its own subagent of that name — mounted with every filesystem tool —
  unless one is given, so the collector takes the name and the default never
  exists.
- A stop is written to the row first; the runner cancels its own run, and a
  run executed elsewhere stops at its next step when it reads the row. An
  ending is written once.
- The planner is given its ask alone - `{question, subject}`, never the
  chat's thread: a hand-off stands on its own, as deepagents' `task` does, and
  a report runs with no checkpointer (its refs live in the run's state, a
  collector's merged into the planner's as each hand-off returns).
  Measured: "모두로 보고서 만들어줘" after a report on one subject's rows was
  rewritten as a list of everything, and the report counted every row - that case is now carried by the subject (`request_report`'s
  `{entity, where}`, checked as a query), and `request_report`'s `question`
  asks to be read on its own, names in place of "그것". Whether a live model
  keeps it is measured by running the chat and reading its trace
  (`make agent-trace`).
- The queue is process memory: the startup sweep marks every `QUEUED` and
  `RUNNING` row `INTERRUPTED`. That sweep assumes **one app process runs the
  runner**, as the batch scheduler's sweep does: a second worker starting
  would settle the first one's live runs. Scale the web tier, not the runner.
- **One representation.** The report is one spec, drawn twice by the frontend:
  on screen with `PRIMITIVES` and as a PDF with `PDF_PRIMITIVES`
  (`components/agent-ui/pdf.tsx`, `@json-render/react-pdf`), which must cover
  every `PrimitiveCode` to compile. A second body (the markdown the report once
  also wrote) is a second place a number could be retyped, and a file that
  drops half the report.
- The report's screen is stored with its data, so it renders the same whatever
  the tables hold tomorrow; a screen that places nothing is refused back to the
  writer (`screen_empty`), and a run that never submits ends `FAILED`
  (`agent_report_missing`).

## LangChain Conformance

What follows the framework's own way, and where this app departs on purpose —
a departure is a decision with a reason, not a gap.

| Concern | Here | LangChain / Deep Agents standard |
|---|---|---|
| Agent | `create_deep_agent` (built on `langchain.agents.create_agent`), through `deep_agent` | same |
| Model | a `BaseChatModel` instance per `llm` row (`LlmModels`) | same; `init_chat_model("provider:model")` is not used — the row owns key, timeout and retry |
| Middleware | `AgentMiddleware` subclass with both `wrap_model_call` and `awrap_model_call`; built-ins `ModelCallLimitMiddleware`, `ModelRetryMiddleware`, `TodoListMiddleware` | same |
| Tools | `StructuredTool.from_function(coroutine=…, args_schema=<JSON Schema>)` | same; a JSON-Schema `args_schema` is accepted as is |
| Custom stream | `get_stream_writer()` in a tool or an answer's check; `astream(stream_mode=["custom", "updates"], version="v2")` - `updates` carries the accepted answer | same |
| Tracing | OpenInference `LangChainInstrumentor` + `using_metadata` | the OpenInference integration for LangChain |
| **Tool argument validation** | the executor validates against `filter_model` and answers a refusal envelope (`tool_arguments_invalid`) the model can correct | LangChain would raise from a Pydantic `args_schema`; the envelope keeps a refusal inside the conversation and on the screen's `/state/<ref>` |
| Conversation memory | a checkpointer (`AsyncPostgresSaver`) and a `thread_id` per reader and conversation; `refs` and `subject` as state keys a middleware declares (`ConversationMemory.state_schema`); result bodies stay in the tool store | same — `MemorySaver`/`InMemoryStore` are refused outright |
| Final answer | `response_format=ToolStrategy(...)` (`Answer.strategy`): `show_screen` for the chat, `submit_report` for the planner; `CheckedAnswer` holds the arguments to the schema and runs the role's check (the screen's repairs, `screen_empty`), refusing in the one shape so the model fixes it | same; a JSON-schema `ToolStrategy` hands its arguments back unchecked, so the check is ours |
| **Collector name** | `general-purpose` | deepagents adds a default subagent of that name with every filesystem tool unless one is given; the exact pin (`deepagents==`) keeps that behaviour from moving |

## Adding A Role (Agent Or Subagent)

1. Build it with `deep_agent(...)` / `subagent(...)` in `app/agent/harness/build.py`
   — never `create_deep_agent` or `create_agent` elsewhere. `offered` names
   every tool it may call - a list, or `Steps` for a workflow whose steps
   offer their own (`_planner_steps`: every step's tools, and the step's);
   `answer` is its
   `Answer` (or `None`: it answers in words), named among what its last step
   offers; `model_calls` is its budget. A role that holds refs across runs
   takes `ConversationMemory(toolkit)` and a checkpointer.
2. Its model is `chat_model(models, llm)`; its run passes
   `recursion_limit(agent, model_calls, answered)` and is opened under
   `traced_llm(llm_id)`.
3. Its prompt is `composed(agent_row, role_row)` and the generated half in
   `app/agent/roles/prompt.py` - only what is the same for every run of it;
   what one run knows (today's date, `_today`) is in the system prompt of a
   run that has one, and in the turn's own message for a role with a thread
   (`turn_context`). The role row is a new
   `agent_prompt` code (`AgentCode`, `ck_agent_prompt_code`, the TS mirror,
   a seed revision) holding only what the role does differently; what the
   role does is described by the tool that calls it.
4. Its test in `tests/agent/` drives it with `ScriptedModel` and asserts what
   it was offered (`model.offers`). What its constructor mounts - the
   subagents, in order, each with its tools and prompt - is asserted on what
   the constructor hands `deep_agent`: the test wraps the role module's own
   `deep_agent` name (`monkeypatch.setattr(<role module>, "deep_agent", ...)`
   with a function that keeps its keyword arguments and calls the real one).
   The compiled graph does not give them back, so nothing is read off it or
   off `deepagents` — verify with `make -C backend test`, then
   `make check-backend-agent`.

## Adding A Control Tool

A tool that is not a read of data (`request_report`, `inspect_ref`,
`describe_components`, `describe_entities`). A tool that reads data is never one of these — it is a
declared `Tool` (below), run by the executor. A role's answer (`show_screen`,
`submit_report`) is no tool: it is the role's `Answer` (Adding A Role).

1. Construct it in the agent module that owns it, named by a `*_TOOL_NAME`
   constant, answering the model through `app/agent/harness/answer.py` (`answered`,
   `refused`, `dumps`) — verify with `make check-backend-agent`.
2. Add the name to that agent's `offered` and describe it in the agent's
   prompt — verify with `make check-backend-agent`.
3. Prove it in the agent's test: the scripted model is offered it
   (`model.offers`) and calling it has its effect — verify with
   `make -C backend test`.

## Adding A New Tool

1. Start from the agent API route in `app/routers/agent_<domain>.py`: a new
   query entity's four routes and a new edge's route are written there
   (`ENTITY_READS` / `EDGE_READS` give each its reads); a composed read is a
   service method first, then its handler — verify with
   `make -C backend typecheck`.
2. Add the `Tool(...)` to `TOOLS` in `app/agent/tools/<domain>.py`, named
   `<domain>_<verb>_<noun>`, with its `kind`, its `endpoint` under `/agent/`,
   `paged=False` for a one-object read, a one-sentence `purpose`, and a
   `ValueSource` for each `list[str]` filter and each path id (reuse the
   module's constant when one exists); a field meaning the model lacks goes
   into the glossary — verify with `make check-backend-agent`.
3. Its declaration is proven in `tests/agent/tools/test_<domain>.py` (its
   shape and the fields it names), the route in `tests/api/test_agent_<domain>.py`
   — verify with `make -C backend test`.
4. Run `make verify` at the root.

## Measuring The Model

Every gate in `make verify` reads source; none runs the model, and the model is
where the chat fails. A live turn is measured by running it and reading what it
did: `make agent-trace c=<conversation id or chat URL>` prints a conversation's
Phoenix traces as the agent's flow - every model call and tool call with what
went in and came back (skill `agent-trace`). A question set judged against a
running chat is not part of this tree: one is written per domain, against the
answers the domain's own readers give, and a question is never invented.

## Never Do These

- Import a provider client outside `app/core/llm.py`, the agent framework
  outside `app/agent/` and `core/llm.py`, or `opentelemetry.sdk` /
  `opentelemetry.exporter` outside `app/core/tracing.py` (the agent uses the
  `opentelemetry.trace` API only).
- Give a deep agent `FilesystemBackend` or a shell/sandbox backend — its files
  live in the run's own state; the model gets no host disk and no shell.
- Offer a model a tool the harness mounted but no one declared, or build an
  agent or subagent anywhere but `app/agent/harness/build.py`.
- Build a model with `init_chat_model` or a `"provider:model"` string, or keep
  agent state in `MemorySaver` / `InMemoryStore`.
- Stream a graph without a `recursion_limit` backstop or outside `traced_llm`.
- Loosen the `deepagents` pin — the agents rely on its internals.
- Import `app.agent` from a service, repository, model, schema or core module.
- Import `app.repositories` from `app/agent/` — call a service.
- Spell `agent:v2:` outside `app/agent/reads/store.py`.
- Put a tool's result body on a span, or into the model's context in bind mode.
- Run a tool anywhere but the executor — the chat, the report and a UI action
  all hand the call to it.
- Rank, sum or count "per X" over a search page, or group a business by its
  name — a rank tool groups by the licence.
- Fill an exact filter with a value no call answered.
- Offer a query entity's own tools by name — `query_entity` routes to them.
- Serve an agent route no tool calls, or a screen route no screen calls.
- Write a tool's name, a `GET /` path or a field's value source into prose —
  a `purpose`, a rule, a component description. Declare it (`endpoint`,
  `ValueSource`) and let the text be generated.
- Split the chat turn into sub-agents to "separate data from UI" — the data is
  separated by binding, not by another model. Subagents belong to a report,
  which has minutes to spend.

## Enforcement

`check-backend-agent` (with `lib/backend-agent.ts`) owns:

| Invariant | Fires when |
|---|---|
| confined imports | a provider client outside `core/llm.py`; LangChain/LangGraph/deepagents outside `agent/` and `core/llm.py`; the OTel SDK outside `core/tracing.py` |
| one constructor | `create_deep_agent` / `create_agent` / `create_react_agent` / `SubAgent` outside `agent/harness/build.py` |
| model source | `init_chat_model` anywhere in `app/` |
| bounded, traced runs | an `.astream(` in `app/agent/` without `recursion_limit`, or in a module with no `traced_llm(` |
| persistence | `MemorySaver` / `InMemorySaver` / `InMemoryStore` anywhere in `app/` |
| host reach | `FilesystemBackend` or a shell/sandbox backend in `app/agent/` |
| pin | `deepagents` or `langgraph-checkpoint-postgres` in `pyproject.toml` is not `==` |
| conversation memory | the chat's `deep_agent(` has no `checkpointer=`; a `deep_agent(`/`subagent(` has no `ConversationMemory(` in its `middleware=[…]`; the report's agent has a `checkpointer=`; `roles/runner.py` names the transcript service; `reads/store.py` builds a key other than `call`/`result`/`memo` or writes a Redis hash; `ConversationState` holds a key other than `refs`/`subject`/`run_from`; `harness/build.py`'s `_guards` does not end with `*checked`; `memory/state.py`'s `chat_thread` keys a thread without both the user and the conversation; a `"thread_id"` is neither `chat_thread(…)` nor a `.thread_id`; `adelete_thread(` is not given `chat_thread(…)`, or a module deletes a conversation and no thread; a router runs `run_turn(` before `get_conversation_by_conversation_id(`; `langgraph.checkpoint.postgres`/`psycopg` imported outside `agent/memory/checkpoint.py` |
| direction, reach, names, store | `app.agent` imported below an entry point; a repository imported by `app/agent/`; a tool not `<domain>_<verb>_<noun>`; `agent:v2:` spelled outside the store |
| vocabulary | the prompt, a tool description or a component row names a tool nobody declares, a `$state` path `state_value` does not fill, or a chart key no item model has |
| tools are the agent API | a tool with no `endpoint=` or one `routers/agent_<domain>.py` does not serve; a GET route no tool's `endpoint` names; a tool whose `endpoint` is not under the agent router's prefix (a screen route) |
| the agent API is the declarations | a query entity (`ENTITIES`) without its list, `/facets` or `/rank` route in `routers/agent_<domain>.py`; a declared edge (`EDGES`) without its `/<source>/{id}/<edge>` route — read through the app (`agentApiIssues`' manifest), five counter-cases self-tested on a planted tree |
| tool = route | a tool's inputs (path + filter model fields) differ from its route's parameters, its `sort_query` from the route's `sort` alias, or its answer (`Page[item]` / `RankPage` / `item`) from the route's return annotation |
| prose restates structure | a tool's `purpose` names a declared tool or a `GET /` path |
| written wordings | an active `agent_prompt` row or an enabled component row names a declared data tool; an active row names a catalog component's code |
| one answer shape | a module that builds a tool (`StructuredTool`, `@tool`) returns `json.dumps(…)` - its answers are `harness/answer.py`'s |
| the rule describes the layer | an `app/agent/<dir>/*.py` module has no row in this rule's Layout table, a row names a module that does not exist, or a control tool (`*_TOOL_NAME`) is named nowhere in this rule |
| llm registration | an unpushed revision seeds `llm` without `CODE`/`PROVIDER`/`MODEL` constants, with an `api_token` key, not `"active": False`, under a name other than `<rev>_seed_<code>_llm.py`, or with a code the app's own `code_follows_model` refuses for its model (five planted cases self-tested) |

What the Python types decide is proven over **every** tools module by
`tests/agent/tools/test_library.py` (it walks `app.agent.tools` as a package, so
a new domain's module is held without a test of its own): every open
`list[str]` filter and every path parameter has a `ValueSource` (an id is a
row a search answered, never guessed), a list's source is a `lookup` whose
rows carry the named field or a bound tool whose summary does, a rank item
model has `key` and an `int`/`float`, a tool pages a list or reads one object.
`tests/agent/reads/test_entity.py` holds the routing of conditions by role and the
index.

The check proves itself before it judges the tree: `lib/backend-agent.ts`
carries planted cases (`SELF_TEST`, `PIN_SELF_TEST`) — each an edge an earlier
pattern let through: an aliased `create_deep_agent`, a one-line `.astream(`, a
`recursion_limit` only in a comment, `from google import genai`, a wildcard
pin — and a pattern that stops catching its case fails the check itself.
Comments and docstrings are stripped before matching, so prose that names a
refused API is not a violation.

What stays a test rather than a check: that each agent is offered exactly
its tools and ends at its limit, that an unoffered call is refused, and that
a turn files one report (`tests/agent/harness/test_build.py`, `roles/test_chat.py`,
`roles/test_runner.py`), because those are behaviour of the running graph. `check-backend-tests` owes every `app/agent/`
module a mirrored `tests/agent/` file.

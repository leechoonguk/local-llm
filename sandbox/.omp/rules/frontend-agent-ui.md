---
description: Frontend agent UI — the json-render primitives the chat agent composes, one component file per PRIMITIVE row, held to its row's props and slots, each with a declared phone form
globs:
      - frontend/src/components/agent-ui/**/*.ts
      - frontend/src/components/agent-ui/**/*.tsx
      - .omp/hooks/lib/frontend-agent-ui.ts
alwaysApply: false
---

# Frontend Agent UI

The chat agent answers with a json-render screen composed from the `component`
catalog (rule://backend-agent). A **PRIMITIVE** is the catalog's unit the browser
draws; a **COMPOSITE** is a template of primitives the server expands before the
stream, so the browser never sees one. This rule is the primitives' frontend half.

A primitive exists twice — a row the agent is told about and a React component
that draws it — written in two languages. Before this rule nothing held them
together: a row with no component was a type the agent could place and the
renderer drew as a blank, and a prop renamed on one side was a prop the model
sent and the component never read.

The row is also what the agent reads, in two halves: the prompt's catalog
index carries each code's `description` (when to use it) and required prop
names, and `describe_components` answers the full `props_schema` and `slots`
of the codes a screen will use. So the `description` is the one place a
primitive's usage is written — which result it binds, which question it
answers — and a written rule may not name the code (rule://backend-agent).
The server holds a placed primitive to the same row (`Screen`): a prop the
row does not declare is dropped, and an element missing a required prop or
giving one a value of the wrong kind is refused before the stream - a `$state`
binding fits any value. A report hands the refusal back to be fixed
(`screen_invalid`).

A URL a primitive takes (`Link.href`, `Image.src`, `Avatar.src`) goes through
`safeUrl` (`values.ts`): an app path or an `http(s)` page, nothing else - a
`javascript:` href would run what the model was talked into writing in the
reader's session, so the element shows its text instead.

## Layout

| Place | Holds |
|---|---|
| `components/agent-ui/primitives/<Code>.tsx` | One primitive: `interface <Code>Props` (its row's `props_schema`) and the default-exported component |
| `components/agent-ui/registry.ts` | `PRIMITIVES` — every primitive file, keyed by its code, imported from its own file — `PrimitiveCode`, the keys another renderer must cover, and `PHONE_FORMS`, each primitive's phone form |
| `components/agent-ui/width.ts` | `useAnswerWidth` — the width the answer gives a primitive, measured on its own box; `PHONE_ANSWER_WIDTH` (230, the answer on a 320px phone); `fluidColumns`, equal tracks with a floor |
| `components/agent-ui/pdf.tsx` | `PDF_PRIMITIVES` — the same codes drawn with `@react-pdf/renderer`, typed `Record<PrimitiveCode, …>` and reading each file's exported `<Code>Props`; `reportPdf`/`downloadReportPdf`, a report's spec as an A4 file in NanumGothic (`public/assets/fonts/`, OFL). Loaded on the click, never with the chat |
| `components/agent-ui/AgentSpecView.tsx` | The renderer the chat and the component preview share |
| `components/agent-ui/stored.ts` | `storedSpec`, a stored screen read back; `drawnTree`, the spec cut to the tree its root heads - what every `<Renderer` is handed |
| `components/agent-ui/values.ts` | How a value reads: numbers, missing bindings, `*_date`/`*_at`, empty text props; the shared `Tone` union |
| `components/agent-ui/records.ts` | `RecordScreensContext` (what opening a table row does) and `ResultExportContext` (how a table's whole is exported) - the page's answers, not a primitive's |
| `components/agent-ui/settled.ts` | Whether the turn has ended — a missing bound value is a skeleton before, a dash after |
| `components/agent-ui/ChartFrame.tsx`, `chart.ts` | The frame the three charts share (title, height, skeleton/empty in the plot's own space) and the rows-to-points reading |
| `types/component.ts` | `AgentSpec` / `AgentElement` — the spec the renderer takes |

Shared, not a screen's: the chat draws answers with it and the component admin
draws previews with it, so what an operator previews is what a reader sees.

## One Catalog, Both Sides

| The row says | The file must |
|---|---|
| `code` | be `primitives/<code>.tsx`, and be a `PRIMITIVES` key imported from that file |
| a property in `props_schema.properties` | declare it in `<Code>Props`, and nothing the row does not name |
| `required` | make exactly those members non-optional |
| `type: string` / `boolean` | type it `string` / `boolean` |
| `type: integer` with `minimum`/`maximum` | type it `number`, or the literal union of exactly that range |
| `enum` | type it the union of exactly those values (an alias declared under `agent-ui/` resolves) |
| `type: array` | type it `T[]` |
| no `type` (any value, usually a `$state` binding) | type it `unknown` |
| `slots` non-empty | draw `children`; with no slot, draw none |

The rows are **read from the database**, not from the seed revisions: the
question is what the agent will be offered tonight. A primitive is therefore
added in four pieces in one change, and the gate fails until all agree:

1. `components/agent-ui/primitives/<Code>.tsx` with `export interface <Code>Props`
   — `check-frontend-agent-ui` compares it with the row.
2. Its `PRIMITIVES` entry in `registry.ts`, and its `PHONE_FORMS` entry
   (below) — `check-frontend-agent-ui`, and `make typecheck` refuses a
   `PrimitiveCode` with no phone form.
3. Its `PDF_PRIMITIVES` entry in `pdf.tsx` — `make typecheck` refuses a
   `PrimitiveCode` the page does not draw.
4. A seed revision inserting its row (`make migrate-gen m="seed <code> primitive"`),
   applied with `make migrate` — `check-frontend-agent-ui` reads the database.

## The Admin Screen Adds Composites Only

`POST /component/` takes `kind: "COMPOSITE"` and a required `spec`; a
PRIMITIVE is a 422 at the boundary. A template is held to its primitives where
it is saved: every element an enabled primitive (`component_unknown_type`), its
literal props the ones the primitive's schema names, of its type and enum, and
every required prop present (`component_props_invalid`). A prop filled by
`{"$param": …}` or bound with `{"$state": …}` is left open — its value exists
only at expansion or render. Checked only at expansion, a `Table` saved
without `columns` expanded into an element nothing could draw, every time the
agent placed it. A primitive's `props_schema`, `slots` and
`spec` are refused on update as well (`component_primitive_locked`) — they are
this directory's contract. An operator edits a primitive's `description` and
`enabled`; everything else about it is code.

## Drawing

Each primitive draws in the app's vocabulary (rule://frontend-design), never
MUI's bare defaults — measured on the first live answers: a bare table showed
no rule between rows, a `title: ""` card drew an empty header, and a metric was
a caption and a dash on the page.

- What is drawn is the tree the root heads (`drawnTree`): a child already on
  its own path, one a second parent lists, or one past `DRAWN_DEPTH_MAX` (32)
  is not followed. The renderer follows children down, so a loop is drawn
  forever - a stored Stack that listed itself froze the reader's tab. The
  server stores trees only (rule://backend-agent-contract, clause 3); this
  keeps any other spec from freezing a reader.
- A text prop the model left `""` is no text: nothing is drawn for it.
- A missing bound value is a skeleton while the turn runs and a dash after
  (`SettledContext`); "not yet" and "nothing" are different facts.
- Numbers print with separators, `*_date` through `formatPortalDate`, `*_at`
  through `formatDateTime` — the list screens' spellings.
- A `Table` row opens its record where one is, **over the conversation**. The
  bound request names the entity (`query.record`, rule://backend-agent), and
  the page that draws the answer says what opening a row of it does (`RecordAt`
  in `RecordScreensContext`, `components/agent-ui/records.ts`) - records are a
  page's to know, not a primitive's: an entity with a record dialog of its own
  opens it by the row's `id`, a row of no such entity opens nothing - never one
  entity's id under another's dialog. The first cell is a button-link (Tab and
  Enter reach it), the rest of the row answers a click the same way, and the
  dialog's close returns to the conversation, which never left the screen. No
  context (the component preview) means no row opens.
- A `Table` offers its whole as a workbook only where the page serves the
  export (`ResultExportContext`): the export is a chat route
  (`POST /<domain>/chat/exports`), so the chat hands the table the call that
  reads the request again, and the preview, with no chat behind it, offers no
  download.
- A `Table` never scrolls sideways - it stands in the transcript, itself a
  scroll. A cell wraps to three lines between words and clips there with its
  whole on hover (`ClippedText lines`); a column of one-word values (a number,
  a date, a code) is never broken. When its own measured width gives a column
  less than `COLUMN_MIN_WIDTH` (112px) - a phone, a narrow window, a pane
  beside the history - each row is a card: a sideways scroll inside a table
  taller than the transcript is a scrollbar the reader never sees.
- A chart plots what it is bound to and aggregates nothing: json-render's own
  example grouped the rows it was handed, and a bound page is at most fifty of
  the table's rows. The counts come from a count tool; an axis value is the
  word the server's glossary gave it, a month `YYYYMM` reads as `YYYY-MM`. A line counts from zero with straight segments (measured: the
  default started at the smallest count and curved between months).

## Every Primitive Has A Phone Form

An answer is drawn in a phone's 230px as often as in a desktop's 738px, and
the window's breakpoint answers neither: the answer is narrower than the
window, and a grid track or a card beside another is narrower still. So every
`PRIMITIVES` key has a `PHONE_FORMS` entry, one of two:

| Form | Means | Held by |
|---|---|---|
| `measured` | The file measures the width the answer gives it — `useAnswerWidth()`, or `<ChartFrame>`, which measures for the charts — and draws a phone form of its own below a width it names: a table's row cards, a bar chart's listed bars, a donut's legend under it, a carousel's one-card swipe, a metric's figure stepped down the type scale until it fits its tile | the file calls `useAnswerWidth(` or renders `<ChartFrame` |
| `fluid` | The one form reflows to `PHONE_ANSWER_WIDTH`, and its line says why: `// phone-ok: <reason>` | the reason is present and not empty |

Whatever the form, a primitive's file holds nothing only a desktop's width
holds:

- No fixed length past `PHONE_ANSWER_WIDTH`: a `width`, `minWidth` or
  `flexBasis` style, a `width={…}` prop or a `flex` basis in px, given a
  number or a constant of the file (arithmetic over its constants included).
  A cap (`maxWidth`) fixes nothing.
- No `whiteSpace: 'nowrap'` without an overflow in the same style object.
- No sideways scroll in a `fluid` primitive (`overflowX: 'auto' | 'scroll'`) -
  inside the transcript's own scroll it is a scrollbar the reader never sees.
  A sideways swipe is a `measured` phone form's choice, never a default.

A text a primitive prints may be a URL or an id with nowhere to break: it
wraps with `overflowWrap: 'anywhere'`. Columns are the box's (`fluidColumns`:
up to the asked count, none under the file's `TRACK_MIN_WIDTH`), never the
window's breakpoints. Under a coarse pointer a link on its own line answers
44px (`TOUCH_REACH_SX`), and a tooltip opens on a tap.

What a check cannot read - the badge's line inside `Label`, MUI's own
`nowrap` and scrollers - is measured on the running screen
(skill://screen-check): every primitive with worst-case content at 320, 390,
600 and 1440, in Korean and English.

## Never Do These

- Add a primitive in one place — a file without a row, a row without a file, or
  either without its `PRIMITIVES` entry.
- Create a PRIMITIVE through the API or the admin screen.
- Type a prop more loosely or more strictly than its row states.
- Put a screen-specific component in `agent-ui/` — it is drawn wherever the
  agent answers.
- Add a primitive without a `PHONE_FORMS` entry, call it `fluid` without a
  `phone-ok:` reason, or call it `measured` without measuring.
- Load a table or list as it scrolls: an answer draws what it was given, and
  lists use pagers.
- Choose a primitive's columns or form by the window's breakpoint — the
  answer is narrower than the window.

## Enforcement

`check-frontend-agent-ui` (with `lib/frontend-agent-ui.ts`) compares the
PRIMITIVE rows, the primitive files and the registry both ways, and each file's
`<Code>Props` and `children` against its row, and each primitive's
`PHONE_FORMS` entry against its file (the phone form above). And every `<Renderer` under `agent-ui/` is handed
`drawnTree(…)`, whose body skips a child on its path and stops at
`DRAWN_DEPTH_MAX` - proven first on planted cases. It also re-reads every enabled
COMPOSITE's template against today's primitives — the templates saved before a
primitive's schema changed under them, which no request ever re-checks. A database that cannot be reached
or is behind the newest revision is reported as dormancy with its reason; the
files-against-registry half still runs.

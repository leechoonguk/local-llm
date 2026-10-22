/**
 * The agent's primitives: one catalog, held on both sides (rule://frontend-agent-ui).
 *
 * A primitive is a row of the `component` table the agent is told about and a
 * React component the browser draws. The two were written by hand in two
 * languages with nothing between them, so either could move alone: a row with
 * no component is a type the agent places and nothing draws (the renderer's
 * fallback is null - a blank, not an error), and a prop renamed on one side is
 * a prop the model sends and the component never reads.
 *
 * Three sources, compared both ways:
 *
 * | Source | Read from |
 * |---|---|
 * | the rows | `component WHERE kind = 'PRIMITIVE'`, from the database itself |
 * | the files | `frontend/src/components/agent-ui/primitives/<Code>.tsx` |
 * | the registry | the keys of `PRIMITIVES` in `components/agent-ui/registry.ts` |
 *
 * And per primitive, its file's `<Code>Props` against its row's `props_schema`
 * - the names, which are required, the value type and an enum's values - and
 * its row's `slots` against whether the component draws `children`.
 *
 * And every stored COMPOSITE's template against the primitives it is built of:
 * each element's type an enabled primitive, its literal props ones the schema
 * names, of the schema's type and enum, and every required prop present. The
 * service checks the same when a template is saved; this is what catches the
 * templates saved before a primitive's schema changed under them, which no
 * request ever re-reads. A prop filled by `$param` or `$state` is left open.
 *
 * And every primitive's phone form (`PHONE_FORMS` in `registry.ts`): one entry
 * per `PRIMITIVES` key, `measured` only where the file measures the width the
 * answer gives it (`useAnswerWidth`, or `<ChartFrame`, which measures for the
 * charts), `fluid` only with a `// phone-ok: <reason>` on its line - and no
 * primitive fixing a length wider than the phone's answer, keeping a line from
 * wrapping with nothing to hold what overruns it, or (a fluid one) scrolling
 * sideways. A primitive written for the desktop alone was a figure, a badge or
 * a tab strip running past a phone's 230px answer, and no gate had a viewport.
 *
 * The rows are asked of the database rather than of the seed revisions: the
 * question is what the agent will be offered tonight, and a revision written
 * and never applied offers nothing. A database that cannot be reached, or is
 * behind the newest revision, is dormancy with its reason - the file half is
 * still checked.
 */

// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readdirSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
import { dormant } from "./hook-dormancy.ts";
import { DatabaseUnavailable, headRevision, queryDatabase } from "./hook-postgres.ts";
import { resolveProjectRoot } from "./hook-project-root.ts";
import { stripComments } from "./frontend-source.ts";

const projectRoot = resolveProjectRoot();

const AGENT_UI_DIR = join(projectRoot, "frontend", "src", "components", "agent-ui");

const PRIMITIVES_DIR = join(AGENT_UI_DIR, "primitives");

const REGISTRY_FILE = join(AGENT_UI_DIR, "registry.ts");

/** Where `PHONE_ANSWER_WIDTH` - the answer's width on the narrowest phone - is declared. */
const WIDTH_FILE = join(AGENT_UI_DIR, "width.ts");

/** The two phone forms a primitive may declare. */
const PHONE_FORM_KINDS = ["measured", "fluid"];

/** What a `measured` primitive's file must call: the one width hook, or the charts' frame that calls it. */
const MEASURES = /\buseAnswerWidth\(|<ChartFrame\b/;

const HOOK = "check-frontend-agent-ui";

/** One primitive as its row states it. */
interface CatalogRow {
  code: string;
  props_schema: PropertySchema;
  slots: string[];
}

/** The part of a JSON Schema this check compares. */
interface PropertySchema {
  type?: string;
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  properties?: Record<string, PropertySchema>;
  required?: string[];
}

/** One stored composite: its code and its template. */
interface CompositeRow {
  code: string;
  spec: { elements?: Record<string, { type?: string; props?: Record<string, unknown> }> } | null;
}

/** The keys that make a template value filled later rather than written now. */
const PLACEHOLDER_KEYS = ["$param", "$state"];

/** One member of a `<Code>Props` interface. */
interface PropMember {
  name: string;
  optional: boolean;
  type: string;
}

// ============================================================
// Functions
// ============================================================

/** Every way the primitives' two halves disagree. */
export function checkAgentUiSync(): string[] {
  if (!existsSync(PRIMITIVES_DIR)) {
    return ["frontend/src/components/agent-ui/primitives/: missing — the agent's primitives have no components to draw them"];
  }
  const files = new Map<string, string>();
  for (const name of readdirSync(PRIMITIVES_DIR)) {
    const match = /^([A-Z][A-Za-z0-9]*)\.tsx$/.exec(name);
    if (match !== null) files.set(match[1], readFileSync(join(PRIMITIVES_DIR, name), "utf-8"));
  }
  if (files.size === 0) {
    return ["components/agent-ui/primitives/: no <Code>.tsx file read — the catalog compared nothing"];
  }

  const issues = checkRegistry([...files.keys()]);
  issues.push(...checkPhoneForms(files));
  issues.push(...checkDrawnTree());
  const aliases = typeAliases();
  const rows = catalogRows();
  if (rows === null) return issues;

  for (const row of rows) {
    const source = files.get(row.code);
    if (source === undefined) {
      issues.push(
        `component row ${row.code}: a PRIMITIVE with no components/agent-ui/primitives/${row.code}.tsx — ` +
          "the agent can place it and the renderer draws a blank",
      );
      continue;
    }
    issues.push(...compareProps(row, source, aliases));
  }
  const seeded = new Set(rows.map((row) => row.code));
  for (const code of files.keys()) {
    if (!seeded.has(code)) {
      issues.push(
        `components/agent-ui/primitives/${code}.tsx: no PRIMITIVE row named ${code} — the agent is ` +
          "never told the component exists; seed it with a revision (make migrate-gen) or delete the file",
      );
    }
  }
  issues.push(...checkComposites(rows));
  return issues;
}

/** Where `drawnTree` - the spec cut to the tree its root heads - is declared. */
const STORED_FILE = join(AGENT_UI_DIR, "stored.ts");

/**
 * The tree guard's planted cases: a pattern that stopped matching its own bad
 * case would pass every renderer.
 */
const DRAWN_TREE_SELF_TEST: ReadonlyArray<{ name: string; file: string; code: string; fires: boolean }> = [
  { name: "a renderer handed the guarded tree", file: "AgentSpecView.tsx", code: "const r = { root: spec.root, elements: drawnTree(spec).elements }\n<Renderer spec={r} />\n", fires: false },
  { name: "a renderer handed the stored elements", file: "AgentSpecView.tsx", code: "const r = { root: spec.root, elements: spec.elements }\n<Renderer spec={r} />\n", fires: true },
  { name: "the guard named only in a comment", file: "pdf.tsx", code: "// drawnTree(spec)\n<Renderer spec={spec} />\n", fires: true },
  { name: "a guard that follows the path and caps the depth", file: "stored.ts", code: "export function drawnTree(spec) {\n  if (path.includes(child) || path.length >= DRAWN_DEPTH_MAX) continue\n}\n", fires: false },
  { name: "a guard that follows every child", file: "stored.ts", code: "export function drawnTree(spec) {\n  return spec\n}\n", fires: true },
];

/**
 * Every json-render `<Renderer` draws the tree its root heads, never the
 * stored elements as they are (rule://frontend-agent-ui, Drawing). Measured: a
 * stored answer whose Stack listed itself froze the reader's tab for good -
 * the renderer follows children down, and nothing stopped it.
 */
function checkDrawnTree(): string[] {
  const issues: string[] = [];
  for (const test of DRAWN_TREE_SELF_TEST) {
    const fired = drawnTreeIssues(test.file, test.code).length > 0;
    if (fired !== test.fires) {
      issues.push(`lib/frontend-agent-ui.ts self-test "${test.name}": expected ${test.fires ? "an issue" : "none"}, got ${fired ? "an issue" : "none"} — the check no longer judges this edge`);
    }
  }
  if (!existsSync(STORED_FILE)) {
    return [...issues, "components/agent-ui/stored.ts: missing — no `drawnTree` keeps a looping spec from freezing a reader"];
  }
  for (const name of readdirSync(AGENT_UI_DIR)) {
    if (/\.tsx?$/.test(name)) issues.push(...drawnTreeIssues(name, readFileSync(join(AGENT_UI_DIR, name), "utf-8")));
  }
  return issues;
}

/** One file's tree-guard problems: a `<Renderer` with no `drawnTree(`, or a `drawnTree` that guards nothing. */
function drawnTreeIssues(file: string, source: string): string[] {
  const code = stripComments(source);
  const where = `components/agent-ui/${file}`;
  if (file === "stored.ts") {
    const guard = /export function drawnTree\b[\s\S]*?\n\}/.exec(code)?.[0] ?? "";
    return /\bpath\.includes\(/.test(guard) && /\bDRAWN_DEPTH_MAX\b/.test(guard)
      ? []
      : [`${where}: \`drawnTree\` must skip a child already on its path and stop at DRAWN_DEPTH_MAX — a looping spec is drawn forever`];
  }
  if (!/<Renderer\b/.test(code) || /\bdrawnTree\(/.test(code)) return [];
  return [`${where}: a <Renderer is handed a spec not cut by \`drawnTree(\` (stored.ts) — a stored spec that loops freezes the reader's tab`];
}

/** Every stored composite's template against the primitives it names. */
function checkComposites(primitives: CatalogRow[]): string[] {
  const byCode = new Map(primitives.map((row) => [row.code, row]));
  const issues: string[] = [];
  for (const line of queryDatabase(
    "SELECT jsonb_build_object('code', code, 'spec', spec::jsonb)::text FROM component " +
      "WHERE kind = 'COMPOSITE' AND enabled ORDER BY code",
  )) {
    const composite = JSON.parse(line) as CompositeRow;
    const elements = composite.spec?.elements;
    if (elements === undefined) {
      issues.push(`component row ${composite.code}: a COMPOSITE with no template elements — it expands into nothing`);
      continue;
    }
    for (const [elementId, element] of Object.entries(elements)) {
      const where = `component row ${composite.code}, element ${elementId}`;
      const primitive = byCode.get(element.type ?? "");
      if (primitive === undefined) {
        issues.push(`${where}: type ${element.type ?? "(none)"} is no PRIMITIVE — the expansion hands the renderer a blank`);
        continue;
      }
      for (const problem of templatePropsProblems(primitive.props_schema, element.props ?? {})) {
        issues.push(`${where} (${primitive.code}): ${problem}`);
      }
    }
  }
  return issues;
}

/** Why a template element's literal props do not fit its primitive's schema. */
function templatePropsProblems(schema: PropertySchema, props: Record<string, unknown>): string[] {
  const properties = schema.properties ?? {};
  const problems: string[] = [];
  for (const name of schema.required ?? []) {
    if (!(name in props)) problems.push(`required prop \`${name}\` is missing — the component reads it`);
  }
  for (const [name, value] of Object.entries(props)) {
    if (isPlaceholder(value)) continue;
    const property = properties[name];
    if (property === undefined) {
      problems.push(`prop \`${name}\` is no prop of the primitive — the component never reads it`);
      continue;
    }
    const mismatch = valueMismatch(property, value);
    if (mismatch !== null) problems.push(`prop \`${name}\` ${mismatch}`);
  }
  return problems;
}

/** Whether a template value, or anything in it, is filled at expansion or render. */
function isPlaceholder(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(isPlaceholder);
  if (value === null || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return PLACEHOLDER_KEYS.some((key) => key in record) || Object.values(record).some(isPlaceholder);
}

/** Why a literal value does not fit a property schema, or null when it does. */
function valueMismatch(schema: PropertySchema, value: unknown): string | null {
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    return `is ${JSON.stringify(value)}, not one of ${schema.enum.map((option) => JSON.stringify(option)).join(" | ")}`;
  }
  const kind = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
  switch (schema.type) {
    case "string":
      return kind === "string" ? null : `is ${kind}, the schema says string`;
    case "boolean":
      return kind === "boolean" ? null : `is ${kind}, the schema says boolean`;
    case "array":
      return kind === "array" ? null : `is ${kind}, the schema says array`;
    case "integer":
    case "number": {
      if (kind !== "number" || (schema.type === "integer" && !Number.isInteger(value))) {
        return `is ${JSON.stringify(value)}, the schema says ${schema.type}`;
      }
      const number = value as number;
      if ((schema.minimum !== undefined && number < schema.minimum) || (schema.maximum !== undefined && number > schema.maximum)) {
        return `is ${number}, outside ${schema.minimum ?? "…"}–${schema.maximum ?? "…"}`;
      }
      return null;
    }
    default:
      return null;
  }
}

/** The registry's keys against the files, both ways, and each key imported from its own file. */
function checkRegistry(codes: string[]): string[] {
  if (!existsSync(REGISTRY_FILE)) {
    return ["components/agent-ui/registry.ts: missing — no file assembles the primitives the renderer draws"];
  }
  const source = readFileSync(REGISTRY_FILE, "utf-8");
  const block = /export const PRIMITIVES\b[^=]*=\s*\{([\s\S]*?)\n\}/.exec(source);
  const keys = block === null ? [] : [...block[1].matchAll(/^\s*([A-Z]\w*)\s*,?\s*$/gm)].map((hit) => hit[1]);
  if (keys.length === 0) {
    return ["components/agent-ui/registry.ts: no key read from `export const PRIMITIVES = { … }` — the registry compared nothing"];
  }
  const issues: string[] = [];
  for (const code of codes) {
    if (!keys.includes(code)) {
      issues.push(`components/agent-ui/registry.ts: PRIMITIVES has no ${code} — primitives/${code}.tsx is drawn by nothing`);
    }
  }
  for (const key of keys) {
    if (!codes.includes(key)) {
      issues.push(`components/agent-ui/registry.ts: PRIMITIVES.${key} has no primitives/${key}.tsx`);
    } else if (!new RegExp(`import ${key} from '@/components/agent-ui/primitives/${key}'`).test(source)) {
      issues.push(`components/agent-ui/registry.ts: ${key} is not imported from primitives/${key} — the key and the file must be one component`);
    }
  }
  return issues;
}

/**
 * Every primitive's phone form: declared once per registry key, and backed by
 * its file - `measured` by a measurement, `fluid` by a reason and by a file
 * with nothing in it that only a desktop's width holds.
 */
function checkPhoneForms(files: Map<string, string>): string[] {
  const where = "components/agent-ui/registry.ts";
  const registry = existsSync(REGISTRY_FILE) ? readFileSync(REGISTRY_FILE, "utf-8") : "";
  const block = /export const PHONE_FORMS\b[^=]*=\s*\{([\s\S]*?)\n\}/.exec(registry);
  if (block === null) {
    return [`${where}: no \`export const PHONE_FORMS = { … }\` read — no primitive says how it reads on a phone`];
  }
  const issues: string[] = [];
  const forms = new Map<string, string>();
  for (const line of block[1].split("\n")) {
    const entry = /^\s*([A-Z]\w*)\s*:\s*'([^']*)'\s*,?\s*(?:\/\/(.*))?$/.exec(line);
    if (entry === null) continue;
    const [, code, form, comment] = entry;
    forms.set(code, form);
    if (!PHONE_FORM_KINDS.includes(form)) {
      issues.push(`${where}: PHONE_FORMS.${code} is '${form}' — a phone form is 'measured' or 'fluid'`);
    } else if (form === "fluid" && !/phone-ok:\s*\S/.test(comment ?? "")) {
      issues.push(
        `${where}: PHONE_FORMS.${code} is 'fluid' with no \`// phone-ok: <reason>\` on its line — ` +
          "say why the one form reads on a phone's answer, or draw a phone form and declare it 'measured'",
      );
    }
  }
  if (forms.size === 0) {
    return [`${where}: no entry read from PHONE_FORMS — the phone forms compared nothing`];
  }
  for (const code of files.keys()) {
    if (!forms.has(code)) {
      issues.push(`${where}: PHONE_FORMS has no ${code} — primitives/${code}.tsx is drawn for the desktop alone until it says how a phone reads it`);
    }
  }
  for (const code of forms.keys()) {
    if (!files.has(code)) issues.push(`${where}: PHONE_FORMS.${code} has no primitives/${code}.tsx`);
  }

  const widthSource = existsSync(WIDTH_FILE) ? readFileSync(WIDTH_FILE, "utf-8") : "";
  const phoneWidth = Number(/export const PHONE_ANSWER_WIDTH = (\d+)/.exec(widthSource)?.[1] ?? NaN);
  if (Number.isNaN(phoneWidth)) {
    issues.push("components/agent-ui/width.ts: no `export const PHONE_ANSWER_WIDTH = <px>` read — fixed lengths compared against nothing");
  }
  for (const [code, source] of files) {
    const file = `components/agent-ui/primitives/${code}.tsx`;
    const code_ = withoutComments(source);
    const form = forms.get(code);
    if (form === "measured" && !MEASURES.test(code_)) {
      issues.push(
        `${file}: PHONE_FORMS says 'measured' and the file measures nothing — call useAnswerWidth() (or draw in <ChartFrame>) ` +
          "and draw the phone form below a width it names; the phone form it declares does not exist",
      );
    }
    if (!Number.isNaN(phoneWidth)) {
      for (const length of fixedLengths(code_)) {
        if (length.px > phoneWidth) {
          issues.push(
            `${file}: \`${length.text}\` fixes ${length.px}px — a phone's answer is ${phoneWidth}px (PHONE_ANSWER_WIDTH); ` +
              "size it by the box (a share, a maxWidth of 100%) or draw a phone form",
          );
        }
      }
    }
    for (const literal of code_.match(/\{[^{}]*whiteSpace:\s*'nowrap'[^{}]*\}/g) ?? []) {
      if (!/\boverflow(?:X)?:|textOverflow:/.test(literal)) {
        issues.push(
          `${file}: \`whiteSpace: 'nowrap'\` with no overflow in the same style — the line runs past a phone's answer; ` +
            "let it wrap, or clip it where the whole is still reachable",
        );
      }
    }
    if (form === "fluid" && /overflowX:\s*'(?:auto|scroll)'/.test(code_)) {
      issues.push(
        `${file}: a 'fluid' primitive that scrolls sideways — inside the transcript's own scroll that is a scrollbar ` +
          "a reader never sees; wrap it, or draw a phone form and declare it 'measured'",
      );
    }
  }
  return issues;
}

/** The file with its comments gone - a comment that explains a width is not one. */
function withoutComments(source: string): string {
  return stripComments(source).replace(/(^|[^:'"`])\/\/.*$/gm, "$1");
}

/**
 * Every length the file fixes a box's width to: a `width`/`minWidth`/`flexBasis`
 * style or a `width={…}` prop given a number or a same-file numeric constant,
 * and a `flex` basis in px. A cap (`maxWidth`) fixes nothing.
 */
function fixedLengths(source: string): Array<{ text: string; px: number }> {
  // A constant is a number or arithmetic over earlier ones (`CARD * 2 + GAP * 8`), resolved in order.
  const constants = new Map<string, number>();
  for (const hit of source.matchAll(/\bconst\s+([A-Z][A-Z0-9_]*)\s*=\s*([A-Z0-9_\s+\-*/().]+?)\s*$/gm)) {
    const expression = hit[2].replace(/[A-Z][A-Z0-9_]*/g, (name) => String(constants.get(name) ?? NaN));
    if (!/^[\d\s+\-*/().]+$/.test(expression)) continue;
    const resolved = Number(new Function(`return (${expression})`)());
    if (Number.isFinite(resolved)) constants.set(hit[1], resolved);
  }
  const value = (token: string): number | null => (/^\d+$/.test(token) ? Number(token) : constants.get(token) ?? null);
  const lengths: Array<{ text: string; px: number }> = [];
  const patterns = [
    /\b(?:width|minWidth|flexBasis)\s*:\s*'?(\w+)(?:px)?'?/g,
    /\b(?:width|minWidth)=\{(\w+)\}/g,
    /\bflex\s*:\s*[`'][^`']*?(?:\$\{(\w+)\}|(\d+))px/g,
  ];
  for (const pattern of patterns) {
    for (const hit of source.matchAll(pattern)) {
      const px = value(hit[1] ?? hit[2] ?? "");
      if (px !== null) lengths.push({ text: hit[0], px });
    }
  }
  return lengths;
}

/** The PRIMITIVE rows, or null (with the reason recorded) when the database cannot answer. */
function catalogRows(): CatalogRow[] | null {
  let rows: string[];
  try {
    const applied = queryDatabase("SELECT version_num FROM alembic_version");
    const head = headRevision();
    if (applied.length !== 1 || applied[0] !== head) {
      dormant(HOOK, `database at revision ${applied[0] ?? "none"}, files at ${head} — run make migrate`);
      return null;
    }
    rows = queryDatabase(
      "SELECT jsonb_build_object('code', code, 'props_schema', props_schema::jsonb, 'slots', slots::jsonb)::text " +
        "FROM component WHERE kind = 'PRIMITIVE' ORDER BY code",
    );
  } catch (error: unknown) {
    if (!(error instanceof DatabaseUnavailable)) throw error;
    dormant(HOOK, error.message.slice(0, 120));
    return null;
  }
  return rows.map((row) => JSON.parse(row) as CatalogRow);
}

/** One primitive's `<Code>Props` and `children` against its row. */
function compareProps(row: CatalogRow, source: string, aliases: Map<string, string>): string[] {
  const file = `components/agent-ui/primitives/${row.code}.tsx`;
  const members = propsInterface(source, row.code);
  if (members === null) {
    return [`${file}: no \`interface ${row.code}Props { … }\` read — its props compared nothing`];
  }
  const issues: string[] = [];
  const properties = row.props_schema.properties ?? {};
  const required = new Set(row.props_schema.required ?? []);
  const declared = new Map(members.map((member) => [member.name, member]));

  for (const [name, schema] of Object.entries(properties)) {
    const member = declared.get(name);
    if (member === undefined) {
      issues.push(`${file}: the row's prop \`${name}\` is not in ${row.code}Props — the model sends it and nothing reads it`);
      continue;
    }
    if (member.optional === required.has(name)) {
      issues.push(
        `${file}: \`${name}\` is ${member.optional ? "optional" : "required"} here and ` +
          `${required.has(name) ? "required" : "optional"} in the row`,
      );
    }
    const mismatch = typeMismatch(schema, member.type, aliases);
    if (mismatch !== null) issues.push(`${file}: \`${name}: ${member.type}\` — ${mismatch}`);
  }
  for (const member of members) {
    if (!(member.name in properties)) {
      issues.push(`${file}: ${row.code}Props.${member.name} is no prop of the row — the model is never told it exists`);
    }
  }

  const drawsChildren = /export default function \w+\(\{[^}]*\bchildren\b[^}]*\}/.test(source);
  if (row.slots.length > 0 && !drawsChildren) {
    issues.push(`${file}: the row has slots ${JSON.stringify(row.slots)} but the component draws no children — its children vanish`);
  }
  if (row.slots.length === 0 && drawsChildren) {
    issues.push(`${file}: the component draws children but the row declares no slot — the agent is told it holds none`);
  }
  return issues;
}

/** The members of `interface <Code>Props`, or null when there is none to read. */
function propsInterface(source: string, code: string): PropMember[] | null {
  const block = new RegExp(`interface ${code}Props\\s*\\{([^}]*)\\}`).exec(source);
  if (block === null) return null;
  const members: PropMember[] = [];
  for (const line of block[1].split("\n")) {
    const member = /^\s*(\w+)(\?)?\s*:\s*(.+?)\s*;?\s*$/.exec(line);
    if (member !== null) members.push({ name: member[1], optional: member[2] === "?", type: member[3] });
  }
  return members.length === 0 ? null : members;
}

/** Why a TypeScript type does not carry a property schema, or null when it does. */
function typeMismatch(schema: PropertySchema, type: string, aliases: Map<string, string>): string | null {
  const resolved = aliases.get(type) ?? type;
  const literals = literalUnion(resolved);
  if (Array.isArray(schema.enum)) {
    const expected = schema.enum.map(String).sort();
    const actual = (literals ?? []).sort();
    return JSON.stringify(expected) === JSON.stringify(actual)
      ? null
      : `the row allows ${expected.join(" | ")}, the type ${actual.length > 0 ? actual.join(" | ") : resolved}`;
  }
  switch (schema.type) {
    case "string":
      return resolved === "string" ? null : "the row says string";
    case "boolean":
      return resolved === "boolean" ? null : "the row says boolean";
    case "integer":
    case "number": {
      if (resolved === "number") return null;
      if (literals === null) return `the row says ${schema.type}`;
      if (schema.minimum === undefined || schema.maximum === undefined) return null;
      const range = Array.from({ length: schema.maximum - schema.minimum + 1 }, (_, index) => String(schema.minimum! + index));
      return JSON.stringify(range) === JSON.stringify([...literals].sort((a, b) => Number(a) - Number(b)))
        ? null
        : `the row allows ${schema.minimum}–${schema.maximum}`;
    }
    case "array":
      return /\[\]$|^Array</.test(resolved) ? null : "the row says array";
    case undefined:
      // An untyped prop takes anything, and a binding is resolved before the component reads it.
      return resolved === "unknown" ? null : "the row leaves it untyped (any value, often a $state binding) — type it unknown";
    default:
      return null;
  }
}

/** `'a' | 'b'` or `1 | 2` as its values, or null when the type is not a literal union. */
function literalUnion(type: string): string[] | null {
  const parts = type.split("|").map((part) => part.trim());
  const values: string[] = [];
  for (const part of parts) {
    const literal = /^'([^']*)'$|^"([^"]*)"$|^(-?\d+)$/.exec(part);
    if (literal === null) return null;
    values.push(literal[1] ?? literal[2] ?? literal[3]);
  }
  return values;
}

/** Every `type <Name> = …` declared under agent-ui, so a shared union resolves where it is used. */
function typeAliases(): Map<string, string> {
  const aliases = new Map<string, string>();
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(entry.name)) {
        for (const alias of readFileSync(path, "utf-8").matchAll(/^export type (\w+)\s*=\s*([^\n]+)$/gm)) {
          aliases.set(alias[1], alias[2].trim());
        }
      }
    }
  };
  walk(AGENT_UI_DIR);
  return aliases;
}

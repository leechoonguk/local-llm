import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { buildSafeWarning, wrapWarning, resetSuppression } from "../lib/hook-safety-guard.ts";
import { guarded } from "../lib/hook-visibility.ts";
import {
  SRC_DIRECTORIES,
  discoverDomains,
  frontendSrc,
  projectRoot,
  readIfPresent,
} from "../lib/frontend-source.ts";
import type { FieldType } from "../lib/frontend-types.ts";
import {
  expectedTsType,
  parseAliases,
  parsePydanticTypes,
  parseTsTypes,
} from "../lib/frontend-types.ts";
import { readBackendModule } from "../lib/frontend-contract.ts";
import { checkRequestContracts } from "../lib/frontend-request-contract.ts";
import { printRuleHint } from "../lib/hook-rule-hint.ts";
import { touchesPath } from "../lib/hook-scope.ts";
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readFileSync, readdirSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
import { MUTATING_TOOLS } from "../lib/hook-mutating-tools.ts";

/**
 * Check-Frontend-Types Post Hook
 *
 * Validates the typed half of the contract from .omp/rules/frontend-contract.md.
 * `check-frontend-contract` compares field *names*; this one compares what is in
 * the fields, and what a request may leave out:
 *
 *   1. request bodies — `<Domain>CreateRequest` / `<Domain>UpdateRequest` against
 *      the TS interfaces of the same name
 *   2. types — every annotation maps to exactly one TS type (`datetime` →
 *      `string`, `UUID` → `string`, `int` → `number`, `Literal[...]` → the same
 *      union, a nested model → its interface, `list[X]` → `X[]`)
 *   3. nullability — `X | None` in a response is `T | null` on the client, never
 *      a bare `T`
 *   4. optionality — a request field with a default is `field?:`, one without is
 *      required: "omitted" and "sent as null" mean different things to an
 *      update endpoint
 *   5. query parameters — a parameter the router reads exists in a params type
 *
 * Asymmetry on purpose: a **request** is what the client may send, so leaving
 * out an optional field is a choice; a **response** is what it will receive, so
 * a missing field is data the screen drops and an extra one is a lie.
 *
 * This is a read-only check — it does NOT block tool calls.
 */

const RESPONSE_SUFFIX = "ReadResponse";

const REQUEST_SUFFIXES = ["CreateRequest", "UpdateRequest"];

/** `OffsetQuery = Annotated[int, Query(ge=0)]` — a router parameter typed with one. */
const QUERY_ALIAS = /^(\w+)\s*=\s*Annotated\[[^,]+,\s*Query\(/gm;

const ROUTER_QUERY_PARAM = /^ {4}(\w+):\s*(\w+)\s*=/;

export default function checkFrontendTypes(pi: ExtensionAPI): void {
  pi.on("tool_result", (event: { toolName?: string; content?: Array<{ type: string; text?: string }> }) => guarded("check-frontend-types", event, () => {
    // backend/app/ 도 범위다 — 이 검사는 백엔드(라우터·스키마 등)와 맞대어 보므로 백엔드만 바뀌어도 깨진다.
    if (!touchesPath(event, ["frontend/", "backend/app/"])) return;
    if (event.toolName && !MUTATING_TOOLS.has(event.toolName)) return;

    const issues = checkFrontendTypesSync();
    if (issues.length === 0) {
      resetSuppression("check-frontend-types");
      return;
    }
    const warning = buildSafeWarning(
      event.toolName,
      "check-frontend-types",
      issues,
      "run make check-frontend-types for details",
    );
    if (warning === null) return;
    console.error(warning);
    return { content: wrapWarning(warning, event.content, "check-frontend-types") };
  }));
}

export function checkFrontendTypesSync(): string[] {
  const issues: string[] = [];
  if (!existsSync(frontendSrc)) return ["frontend/src/: directory not found"];

  const sharedTs = readIfPresent(join(SRC_DIRECTORIES.types, "api.ts"));
  if (sharedTs === null) {
    return ["frontend/src/types/api.ts: missing — the shared wire types are the contract"];
  }

  for (const domain of discoverDomains()) {
    issues.push(...checkDomainTypes(domain, sharedTs));
  }
  issues.push(...checkQueryParams(sharedTs));
  issues.push(...checkRequestContracts(projectRoot, frontendSrc, SRC_DIRECTORIES.lib));
  return issues;
}

/**
 * Type aliases the schema module imports from elsewhere in `app`.
 *
 * The schema is the contract's shape; a closed vocabulary is often declared with
 * the constraint it mirrors (`app/core/integration.py`) and imported. Following
 * the import is what keeps "the union on both sides is the same union" checkable
 * without copying the literals into the schema.
 */
function importedAliases(source: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const hit of source.matchAll(/^from app\.((?:\w+\.)*\w+) import (\([^)]*\)|[^\n]+)$/gm)) {
    const modulePath = join(projectRoot, "backend", "app", ...hit[1].split("."));
    if (!existsSync(`${modulePath}.py`)) continue; // existence-ok: a package import, not a module
    const declared = parseAliases(readFileSync(`${modulePath}.py`, "utf-8"), "py");
    for (const name of hit[2].replace(/[()]/g, "").split(",").map((part: string) => part.trim())) {
      const alias = declared.get(name);
      if (alias !== undefined) found.set(name, alias);
    }
  }
  return found;
}

/** Every request and response model of one domain, field by field, type by type. */
function checkDomainTypes(domain: string, sharedTs: string): string[] {
  const issues: string[] = [];
  const backendSource = readBackendModule(projectRoot, "schemas", `${domain}.py`);
  const frontendSource = readIfPresent(join(SRC_DIRECTORIES.types, `${domain}.ts`));
  if (backendSource === null || frontendSource === null) return issues;

  // One parse over both files: `User extends AuditedResource` crosses the file
  // boundary, and resolving each file alone loses every inherited field.
  const combined = `${sharedTs}\n${frontendSource}`;
  const pyTypes = parsePydanticTypes(backendSource);
  const tsTypes = parseTsTypes(combined);
  const pyAliases = parseAliases(backendSource, "py");
  // A vocabulary declared once and imported: `CallMethod`/`CallOutcome` live in
  // `app/core/integration.py` beside the CHECK constraints they mirror, and
  // reading only the schema module reported them as unreadable annotations while
  // the union on both sides agreed exactly.
  for (const [name, alias] of importedAliases(backendSource)) {
    if (!pyAliases.has(name)) pyAliases.set(name, alias);
  }
  const tsAliases = parseAliases(combined, "ts");
  const label = `frontend/src/types/${domain}.ts`;

  const overWire = wireReachableModels(pyTypes);

  for (const [model, fields] of pyTypes) {
    const target = modelToInterface(model);
    if (target === null) continue;
    // A request model the API never accepts over HTTP is not the client's to
    // express. `BatchRunCreateRequest` is written by the scheduler, and demanding
    // a TypeScript twin for it asks the browser to declare a body no endpoint
    // takes. Reachability, not a list: a nested model like
    // `IntegrationOperationCreateRequest` arrives inside the provider body a
    // router does accept, so it stays in.
    if (!overWire.has(model)) continue;
    const declared = tsTypes.get(target);
    if (declared === undefined) {
      // Every request model the server accepts, nested ones included: the
      // backend is the canonical shape, and a client that cannot express a
      // field the API takes is a gap nobody discovers until they need it.
      // 고칠 형태를 말한다 — "counterpart 가 없다" 만으로는 무엇을 쓸지 몰라 세션마다 같은 위반이 남았다.
      issues.push(
        `${label}: no interface ${target} — ${model} has no TypeScript counterpart; add ` +
          `\`export interface ${target} {\` to ${label} with one field per ${model} field`,
      );
      continue;
    }
    const isResponse = model.endsWith(RESPONSE_SUFFIX);

    for (const [field, py] of fields) {
      const ts = declared.get(field);
      if (ts === undefined) {
        issues.push(`${label}: ${target} is missing ${field} — ${model} declares it`);
        continue;
      }
      issues.push(
        ...compareField({
          label,
          target,
          model,
          field,
          py,
          ts,
          isResponse,
          pyAliases,
          tsAliases,
          tsTypes,
        }),
      );
    }
    for (const field of declared.keys()) {
      if (!fields.has(field)) {
        issues.push(`${label}: ${target} declares ${field}, which ${model} does not`);
      }
    }
  }
  return issues;
}

/** One field: base type, nullability, and — for requests — optionality. */
function compareField(context: {
  label: string;
  target: string;
  model: string;
  field: string;
  py: FieldType;
  ts: FieldType;
  isResponse: boolean;
  pyAliases: Map<string, string>;
  tsAliases: Map<string, string>;
  tsTypes: Map<string, unknown>;
}): string[] {
  const { label, target, model, field, py, ts, isResponse, pyAliases, tsAliases, tsTypes } = context;
  const issues: string[] = [];
  const where = `${label}: ${target}.${field}`;

  // A nested value model with neither suffix (`AgentRunSubject`, a part of a
  // read) is mirrored under its own name: it is read, never sent on its own.
  const nested = (name: string): string | null =>
    modelToInterface(name) ?? (tsTypes.has(name) ? name : null);
  const expected = expectedTsType(py.base, pyAliases, nested);
  if (expected === null) {
    issues.push(
      `${where}: cannot read the server annotation \`${py.base}\` — teach the parser or ` +
        "simplify the schema",
    );
  } else {
    const actual = tsAliases.get(ts.base) ?? ts.base;
    const wanted = tsAliases.get(expected) ?? expected;
    if (actual !== wanted) {
      // Each side is named by where it lives and printed resolved. A request model keeps
      // its name on the client and an alias keeps its name in both languages, so the bare
      // names read "X.code is `Code` but X.code is `Code`" while the members differ.
      const tsSide = actual === ts.base ? `\`${ts.base}\`` : `\`${ts.base}\` (= ${actual})`;
      const pySide = wanted === py.base ? `\`${py.base}\`` : `\`${py.base}\` (= ${wanted})`;
      issues.push(
        `${where} is ${tsSide} in the frontend type, but the backend schema ` +
          `${model}.${field} is ${pySide}${unionDifference(actual, wanted)}`,
      );
    }
  }

  if (isResponse) {
    // `unknown` already admits null, so demanding `| null` beside it would be
    // asking for a distinction TypeScript does not make.
    if (py.nullable && !ts.nullable && ts.base !== "unknown") {
      issues.push(
        `${where} is not nullable but ${model}.${field} is \`| None\` — the server sends null`,
      );
    }
    if (!py.nullable && ts.nullable) {
      issues.push(`${where} allows null, which ${model}.${field} never sends`);
    }
    if (ts.optional) {
      issues.push(`${where} is optional, but a response carries every field`);
    }
    return issues;
  }

  if (py.optional !== ts.optional) {
    issues.push(
      py.optional
        ? `${where} is required but ${model}.${field} has a default — an omitted field means ` +
            '"leave it alone"'
        : `${where} is optional but ${model}.${field} has no default — omitting it is a 422`,
    );
  }
  if (ts.nullable && !py.nullable) {
    issues.push(`${where} may send null, which ${model}.${field} rejects`);
  }
  return issues;
}

/** When both sides are member lists, which members only one side has; "" otherwise. */
function unionDifference(actual: string, wanted: string): string {
  if (!actual.includes(" | ") && !wanted.includes(" | ")) return "";
  const have = new Set(actual.split(" | "));
  const want = new Set(wanted.split(" | "));
  const missing = [...want].filter((member) => !have.has(member));
  const extra = [...have].filter((member) => !want.has(member));
  const parts = [
    ...(missing.length > 0 ? [`the frontend type lacks ${missing.join(", ")}`] : []),
    ...(extra.length > 0 ? [`the backend schema has no ${extra.join(", ")}`] : []),
  ];
  return parts.length > 0 ? ` — ${parts.join("; ")}` : "";
}

/** A query parameter the router reads must exist as a field of a params type. */
function checkQueryParams(sharedTs: string): string[] {
  const issues: string[] = [];
  // existence-ok: dependencies/query.py is imported by every router — the backend build owns it.
  const dependency = readBackendModule(projectRoot, "dependencies", "query.py");
  if (dependency === null) return issues;

  QUERY_ALIAS.lastIndex = 0;
  const aliases = new Set([...dependency.matchAll(QUERY_ALIAS)].map((match: string[]) => match[1]));
  if (aliases.size === 0) return issues;

  const declared = new Set<string>();
  for (const fields of parseTsTypes(sharedTs).values()) {
    for (const field of fields.keys()) declared.add(field);
  }
  for (const domain of discoverDomains()) {
    const routerSource = readBackendModule(projectRoot, "routers", `${domain}.py`);
    if (routerSource === null) continue;
    for (const line of routerSource.split("\n")) {
      const match = ROUTER_QUERY_PARAM.exec(line);
      if (match === null || !aliases.has(match[2])) continue;
      if (declared.has(match[1])) continue;
      issues.push(
        `frontend/src/types/api.ts: no ${match[1]} — backend/app/routers/${domain}.py reads it ` +
          "as a query parameter, so a call that omits it takes the server default silently",
      );
    }
  }
  return issues;
}

/** `UserReadResponse` → `User`; a request model keeps its own name. */
function modelToInterface(model: string): string | null {
  for (const suffix of [RESPONSE_SUFFIX, ...REQUEST_SUFFIXES]) {
    if (!model.endsWith(suffix)) continue;
    return suffix === RESPONSE_SUFFIX ? model.slice(0, -suffix.length) : model;
  }
  return null;
}

/**
 * The models that actually cross the wire, nested ones included.
 *
 * Roots are what the routers name: the bodies they accept (`data: <X>Request`,
 * the one body shape `backend-router-params` allows) and the models they return
 * (the handler's annotation, `Page[X]` unwrapped). The closure then follows
 * field annotations, because `IntegrationUpdateRequest` carries
 * `operations: list[IntegrationOperationCreateRequest]` — replacing a provider
 * is how that nested body arrives, so the client must be able to express it.
 *
 * A model nothing reaches is written by the server for itself. `batch_run` and
 * `batch_step` have full schema sets because the domain rule requires them, but
 * the browser never posts a run or a step — demanding TypeScript twins would be
 * asking the client to declare shapes the API neither takes nor sends.
 */
function wireReachableModels(pyTypes: Map<string, Map<string, FieldType>>): Set<string> {
  const routersDir = join(projectRoot, "backend", "app", "routers");
  const reachable = new Set<string>();
  if (!existsSync(routersDir)) return reachable;

  const queue: string[] = [];
  for (const file of readdirSync(routersDir)) {
    if (!file.endsWith(".py")) continue;
    const source = readFileSync(join(routersDir, file), "utf-8");
    for (const match of source.matchAll(/\bdata\s*:\s*(\w+Request)\b/g)) queue.push(match[1]);
    // `-> Page[XReadResponse]:` and `-> XReadResponse:` are the same root.
    for (const match of source.matchAll(/->\s*(?:Page\[)?(\w+Response)\b/g)) queue.push(match[1]);
  }

  while (queue.length > 0) {
    const model = queue.pop()!;
    if (reachable.has(model)) continue;
    reachable.add(model);
    for (const field of (pyTypes.get(model) ?? new Map<string, FieldType>()).values()) {
      for (const referenced of field.base.matchAll(/\b(\w+(?:Request|Response))\b/g)) {
        if (!reachable.has(referenced[1])) queue.push(referenced[1]);
      }
    }
  }
  return reachable;
}

// Direct execution (make check-frontend-types): run the check and print results.
if (typeof process !== "undefined" && process.argv[1]?.endsWith("check-frontend-types.ts")) {
  const issues = checkFrontendTypesSync();
  console.log("==> check-frontend-types");
  if (issues.length === 0) {
    console.log("    PASS: request and response types match the backend, field for field");
    process.exit(0);
  }
  for (const issue of issues) {
    console.log(`    FAIL: ${issue}`);
  }
  printRuleHint("check-frontend-types");
  console.log(`    ${issues.length} issue(s) found`);
  process.exit(1);
}

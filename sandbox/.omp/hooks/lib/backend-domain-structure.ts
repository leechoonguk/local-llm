// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { balanced, layerFiles, routeHeads } from "./backend-layout.ts";
import { ledgerTablesOf } from "./backend-ledger-feeds.ts";
import { derivedTablesOf } from "./backend-derivations.ts";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
import { resolveProjectRoot } from "./hook-project-root.ts";

/**
 * Domain structure checks — 5-layer CRUD pattern (backend-domain.md).
 *
 * Validates:
 *   - model filename format (<name>.py, lowercase alphanumeric)
 *   - data chain existence (model → schema → repository → service; router optional)
 *   - file contents per layer (model/schema/repository/service/router/DI/main/env)
 *   - the schema layer's public surface (Pydantic classes + to_read/to_read_list)
 *   - no generic `find_stale` finder (retention is per-domain, by its own column)
 *
 * Pure validation — no ast-grep, no side effects. Called by the
 * check-backend-domain orchestrator.
 */

const projectRoot = resolveProjectRoot();

/**
 * The only module-level functions a schema module may expose.
 *
 * Not a style list: these two are the layer's documented surface
 * (backend-domain.md), and every other public function in `schemas/` is logic
 * that belongs to whoever calls it.
 */
const SCHEMA_PUBLIC_FUNCTIONS = new Set(["to_read", "to_read_list"]);

/**
 * A schema module exposes its Pydantic classes and nothing else but
 * `to_read`/`to_read_list`.
 *
 * Measured on this repository: a ledger domain grew two public functions in
 * `schemas/` — one building a request object out of an external API record,
 * one normalising a timestamp a driver had handed back naive. Both were
 * imported by the service, both passed every gate, and neither belonged to the
 * schema layer: the first is a constructor of the class it returns, the second
 * is a comparison detail of the caller. The reason they landed there is
 * mechanical, not careless — `domain/service-method-async.yml` forbids a sync
 * `def` anywhere in `services/`, so `schemas/` is the nearest place a helper
 * compiles, and nothing was watching it.
 *
 * The fix a violation names is therefore concrete: put a constructor on the
 * class (`<Class>.from_record`), and keep a caller's detail in the caller.
 */
/**
 * `user` → `User`, `library_title` → `LibraryTitle`.
 *
 * Capitalising the first letter alone was enough while every flat domain was one
 * word: the first two-word table (`library_title`, one of several sibling
 * tables of one domain) made this check demand a class called
 * `Library_title`, which no Python file would ever be allowed to declare.
 */
/**
 * One entry per schema file: `[leaf, source]`, with `null` for a flat domain.
 *
 * The families a file may declare depend on which leaf it is, so the check
 * reads the files apart rather than through `readLayerSource`'s concatenation.
 */
function schemaLeafSources(schemaDir: string, name: string): [string | null, string][] {
  const flat = join(schemaDir, `${name}.py`);
  if (existsSync(flat)) return [[null, readFileSync(flat, "utf-8")]];
  const folder = join(schemaDir, name);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((file: string) => file.endsWith(".py") && file !== "__init__.py")
    .sort()
    .map((file: string): [string | null, string] => [
      file.replace(/\.py$/, ""),
      readFileSync(join(folder, file), "utf-8"),
    ]);
}

function pascalCase(domain: string): string {
  return domain
    .split("_")
    .map((part: string) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

export function checkSchemaSurface(base: string): string[] {
  const issues: string[] = [];
  const schemaDir = join(base, "schemas");
  if (!existsSync(schemaDir)) return issues;

  for (const file of layerFiles(schemaDir)) {
    const source = readFileSync(join(schemaDir, file), "utf-8");
    for (const declaration of source.matchAll(/^(?:async )?def (\w+)\(/gm)) {
      const name = declaration[1];
      if (name.startsWith("_") || SCHEMA_PUBLIC_FUNCTIONS.has(name)) continue;
      issues.push(
        `schemas/${file}: \`${name}()\` is a public function in the schema layer — ` +
          "its surface is the Pydantic classes plus to_read/to_read_list. Put a " +
          "constructor on the class it builds (`<Class>.from_record`), keep a " +
          "caller's detail in the caller, or make it module-private (`_name`)",
      );
    }
  }
  return issues;
}

/**
 * `to_read()` 가 내놓는 클래스는 행의 감사 필드(`created_by`·`updated_by`·`created_at`·`updated_at`)를 싣는다 —
 * backend-domain.md 의 ReadResponse 행("Base + `id`, audit fields, timestamps"). 모든 모델이 AuditMixin 을 쓰므로
 * 읽기 응답에서 그것이 빠지면 누가 언제 만들고 고쳤는지가 API 에서 사라진다. 측정(decks/harness-history): 감사 필드 없는
 * 읽기 응답을 서비스가 그대로 돌려줘 `created.created_by` 를 읽는 호출이 깨졌고, 어떤 검사도 그 행을 보지 않았다.
 * 필드는 그 클래스 몸통이나 같은 파일 안의 기반 클래스 사슬에서 찾는다(`DetailReadResponse(ReadResponse)` 같은 상속).
 * `to_read` 가 `model_validate` 대신 생성자(`ReadResponse(id=..., ...)`)로 지어도 같은 클래스를 내놓는다 — 대상을
 * `model_validate` 로만 찾던 판은 생성자로 지은 셀의 감사 필드 누락을 놓쳤다(근거: decks/harness-history).
 */
const AUDIT_FIELDS = ["created_by", "updated_by", "created_at", "updated_at"];
export function checkReadCarriesAudit(base: string): string[] {
  const issues: string[] = [];
  const schemaDir = join(base, "schemas");
  if (!existsSync(schemaDir)) return issues;
  for (const file of layerFiles(schemaDir)) {
    const source = readFileSync(join(schemaDir, file), "utf-8");
    const target = source.match(/^def to_read\([^)]*\)[^:]*:[\s\S]*?return (\w+)(?:\.model_validate)?\(/m)?.[1];
    if (!target) continue;
    const classes = new Map<string, { bases: string[]; fields: Set<string> }>();
    for (const block of source.matchAll(/^class (\w+)\(([^)]*)\):\n((?:(?:[ \t]+.*|[ \t]*)\n)*)/gm)) {
      const fields = new Set([...block[3].matchAll(/^[ \t]+(\w+)\s*:/gm)].map((m) => m[1]));
      classes.set(block[1], { bases: block[2].split(",").map((b: string) => b.trim()), fields });
    }
    const carried = new Set<string>();
    const seen = new Set<string>();
    const walk = (name: string): void => {
      const cls = classes.get(name);
      if (!cls || seen.has(name)) return;
      seen.add(name);
      for (const f of cls.fields) carried.add(f);
      for (const b of cls.bases) walk(b);
    };
    walk(target);
    if (!classes.has(target)) continue;
    const missing = AUDIT_FIELDS.filter((f) => !carried.has(f));
    if (missing.length) {
      issues.push(
        `schemas/${file}: ${target} (what to_read returns) has no ${missing.join(", ")} — a read response carries the row's ` +
          "audit fields and timestamps (backend-domain.md, the ReadResponse row), so who made and changed it, and when, reach the API",
      );
    }
  }
  return issues;
}

/**
 * Under asyncio there is no safe lazy default: a relationship touched outside a
 * loaded query raises `MissingGreenlet` from deep inside greenlet plumbing, at
 * whichever endpoint happens to touch it first. `lazy="raise_on_sql"` moves that
 * failure to the access itself with a sentence a reader can act on, and makes
 * the eager-load contract enforceable by the runtime instead of by review.
 */
/**
 * `find_stale` is banned by name, in every repository and service.
 *
 * It used to be the template: every repository had to define it and had to
 * filter `created_at < older_than`. Measured across the tree the day it was
 * removed: fourteen definitions, zero business callers — pure scaffolding —
 * and the one blanket semantic was wrong for every table that has a real
 * retention story. A user is stale by last activity, a token by its own
 * expiry (`find_expired`/`expires_at`), a run by when it finished
 * (`find_finished_before`/`finished_at`). Purging any of them by creation
 * date deletes active rows.
 *
 * So a retention finder is named for its semantic and its column, and exists
 * only where something calls it. A master table gets none.
 */
export function checkNoGenericStaleFinder(base: string): string[] {
  const issues: string[] = [];
  for (const layer of ["repositories", "services"]) {
    const layerDir = join(base, layer);
    if (!existsSync(layerDir)) continue;
    for (const file of layerFiles(layerDir)) {
      const source = readFileSync(join(layerDir, file), "utf-8");
      const line = source.split("\n").findIndex((text: string) => text.includes("def find_stale("));
      if (line === -1) continue;
      issues.push(
        `${layer}/${file}:${line + 1}: \`find_stale\` is the retired blanket finder — name the ` +
          "semantic and its column (find_expired/expires_at, find_finished_before/finished_at), " +
          "and only where a caller exists; a created_at purge deletes active rows",
      );
    }
  }
  return issues;
}

export function checkRelationshipLoading(base: string): string[] {
  const issues: string[] = [];
  const modelsDir = join(base, "models");
  if (!existsSync(modelsDir)) return issues;

  // A folder domain's tables are one level down, and a relationship declared
  // there needs its `lazy=` policy just as much — under asyncio a forgotten
  // eager load is a MissingGreenlet in production, not a slow query.
  for (const file of layerFiles(modelsDir)) {
    const source = readFileSync(join(modelsDir, file), "utf-8");
    // The call spans lines the way `ruff format` breaks it (and may sit in
    // parentheses of its own); read to the parenthesis that closes it.
    for (const match of source.matchAll(/^\s*(\w+):[^\n]*=\s*(?:\(\s*)?relationship\(/gm)) {
      const call = balanced(source, match.index + match[0].length - 1);
      if (/lazy=/.test(call)) continue;
      const line = source.slice(0, match.index).split("\n").length;
      issues.push(
        `models/${file}:${line}: ${match[1]} declares no \`lazy=\` policy — ` +
          'under asyncio use lazy="raise_on_sql" so a forgotten eager load fails at the ' +
          "access instead of raising MissingGreenlet in production",
      );
    }
  }
  return issues;
}

/**
 * A column's closed vocabulary survives into the schema that exposes it.
 *
 * `check-backend-table-design` already requires a short type/status/mode column
 * to carry `CheckConstraint("<col> IN (...)")`. That is where the vocabulary is
 * *decided*; this is where it is **kept**. A schema field that widens the column
 * back to `str` throws the set away at the only layer a client can read, and the
 * loss is silent in both directions — the server still refuses a bad value, so
 * nothing fails until a reader has to guess what the column can hold.
 *
 * The chain this closes: constraint → `Literal[...]` → (`check-frontend-types`,
 * which already maps a `Literal` to the same TS union) → the union a screen
 * switches on. Measured before it existed: `integration_field` kept its four
 * vocabularies through all three layers while `batch_run.status`,
 * `batch_run.trigger`, `batch_step.status`, `integration_call.method` and
 * `integration_call.outcome` were `str` in their schemas — and the TS side had
 * been narrowed by hand, answerable to nothing.
 *
 * Model file and schema file mirror by path (`models/batch/run.py` ↔
 * `schemas/batch/run.py`), which is what keeps a `status` on one table from being
 * compared against another table's.
 */
export function checkClosedVocabularyExposed(base: string): string[] {
  const issues: string[] = [];
  const modelsDir = join(base, "models");
  const schemasDir = join(base, "schemas");
  if (!existsSync(modelsDir) || !existsSync(schemasDir)) return issues;

  for (const relative of layerFiles(modelsDir)) {
    const source = readFileSync(join(modelsDir, relative), "utf-8");
    const schemaPath = join(schemasDir, relative);
    for (const [column, values] of closedValueSets(source)) {
      if (!existsSync(schemaPath)) continue;
      const schema = readFileSync(schemaPath, "utf-8");
      for (const annotation of fieldAnnotations(schema, column)) {
        const declared = literalValues(schema, annotation, base);
        if (declared === null) {
          issues.push(
            `schemas/${relative}: ${column}: ${annotation} widens a closed set back to a ` +
              `free string — the column accepts only ${values.join(", ")}, so declare a ` +
              "Literal alias and let the reader switch on it",
          );
          continue;
        }
        const missing = values.filter((value: string) => !declared.has(value));
        const extra = [...declared].filter((value: string) => !values.includes(value));
        if (missing.length === 0 && extra.length === 0) continue;
        issues.push(
          `schemas/${relative}: ${column} declares a Literal the constraint does not ` +
            `match — ${missing.length > 0 ? `missing ${missing.join(", ")}` : ""}` +
            `${missing.length > 0 && extra.length > 0 ? "; " : ""}` +
            `${extra.length > 0 ? `not in the constraint: ${extra.join(", ")}` : ""}`,
        );
      }
    }
  }
  return issues;
}

/**
 * An input the API accepts must fit the column that stores it.
 *
 * The frontend/backend length parity (`check-frontend-contract`) compares a form
 * against the schema. This is the layer below it, and its failure is worse: a
 * value the schema admits and the column cannot hold is not a 422, it is an
 * `IntegrityError` from the database — a 500 the user cannot act on and the log
 * reports as a server fault rather than bad input.
 *
 * Three ways to get there, and all are checked:
 *
 * - the schema caps higher than the column (`max_length=200` into `String(120)`);
 * - the schema does not cap at all, so any string reaches a bounded column;
 * - the table bounds a number (`CheckConstraint("fee >= 0")`) and the request
 *   field has no `ge`/`gt`/`le`/`lt` at least as strict, so the refusal is the
 *   database's, not the schema's.
 *
 * Only `*CreateRequest` / `*UpdateRequest` matter: those are the inputs. A read
 * response carries what the row already holds, so a bound there proves nothing.
 *
 * Model and schema mirror by path, the same correspondence the closed-vocabulary
 * check uses, which is what keeps one table's `code` from being measured against
 * another table's column.
 */
export function checkColumnLengthParity(base: string): string[] {
  // A field declared by both the create and the update request produces the
  // same sentence twice, and the fix is the one constant both read.
  const issues = new Set<string>();
  const modelsDir = join(base, "models");
  const schemasDir = join(base, "schemas");
  if (!existsSync(modelsDir) || !existsSync(schemasDir)) return [];

  for (const relative of layerFiles(modelsDir)) {
    const schemaPath = join(schemasDir, relative);
    if (!existsSync(schemaPath)) continue;
    const model = readFileSync(join(modelsDir, relative), "utf-8");
    const columns = stringColumns(model, base);
    const bounds = numericBounds(model);
    if (columns.size === 0 && bounds.length === 0) continue;

    const schema = readFileSync(schemaPath, "utf-8");
    const constants = resolvedConstants(schema, base);
    for (const [field, declaration] of requestFields(schema, /\b(?:int|float|Decimal)\b/)) {
      for (const bound of bounds) {
        if (bound.column !== field || admitsOnly(declaration, bound, constants)) continue;
        const keyword = { ">=": "ge", ">": "gt", "<=": "le", "<": "lt" }[bound.op];
        issues.add(
          `schemas/${relative}: ${field} has no ${keyword}=${bound.value} but the table checks ` +
            `\`${field} ${bound.op} ${bound.value}\` — a value outside it is refused by the database ` +
            `as a 500, not by the schema as a 422; add ${keyword}=${bound.value} to its Field(...) in ` +
            "every Create/Update request that declares or inherits it",
        );
      }
    }
    for (const [field, declaration] of requestFields(schema, /\bstr\b/)) {
      const column = columns.get(field);
      if (column === undefined) continue;

      // 두 문구는 쓸 값을 말한다 — 결과만 말하던 문구에 세션이 고칠 곳을 찾지 못하고 같은 위반을 되풀이했다.
      const capped = /\bmax_length\s*=\s*(\w+)/.exec(declaration);
      if (capped === null) {
        issues.add(
          `schemas/${relative}: ${field} accepts any length but the column is ` +
            `String(${column}) — an over-long value is refused by the database as a 500, ` +
            `not by the schema as a 422; add max_length=${column} to its Field(...) — e.g. ` +
            `\`${field}: str = Field(max_length=${column})\`, keeping its type and default — in ` +
            "every Create/Update request that declares it",
        );
        continue;
      }
      const declared = /^\d+$/.test(capped[1]) ? Number(capped[1]) : constants.get(capped[1]);
      if (declared === undefined || declared <= column) continue;
      issues.add(
        `schemas/${relative}: ${field} caps at ${declared} but the column is ` +
          `String(${column}) — the schema admits a value the database then refuses; set ` +
          `max_length=${column} on it`,
      );
    }
  }
  return [...issues];
}

/**
 * 테이블이 기본값을 가진 열(`mapped_column(..., default=True)`)은 만드는 요청에서도 생략할 수 있어야 한다 —
 * Create 요청이 그 필드를 기본값 없이 선언하면, 열의 기본값이 있는데도 그 값을 빼고 만드는 호출(API·서비스·테스트)이
 * 422/ValidationError 로 거부된다. 측정(decks/harness-history): `active` 열은 `default=True` 인데 요청이
 * `active: bool` 이어서 `active` 없이 만드는 레퍼런스 호출이 전부 깨졌다. 레포지터리가 받는 `CreateInternal` 도 같다 —
 * 요청은 고쳤는데 Internal 이 따로 `active: bool` 을 선언해 레포지터리를 직접 부르는 호출이 깨진 셀이 있었다(decks/harness-history).
 * 요청이 없는 내부 전용 테이블(서비스가 값을 다 채우는 `IntegrationCallCreateInternal`)의 Internal 은 대상이 아니다.
 */
export function checkCreateDefaultParity(base: string): string[] {
  const issues = new Set<string>();
  const modelsDir = join(base, "models");
  const schemasDir = join(base, "schemas");
  if (!existsSync(modelsDir) || !existsSync(schemasDir)) return [];
  for (const relative of layerFiles(modelsDir)) {
    const schemaPath = join(schemasDir, relative);
    if (!existsSync(schemaPath)) continue;
    const model = readFileSync(join(modelsDir, relative), "utf-8");
    const defaulted = new Set<string>();
    for (const m of model.matchAll(/^\s{4}(\w+):\s*Mapped\[[^\]]+\]\s*=\s*mapped_column\(([\s\S]*?)\)\s*$/gm)) {
      if (/\bdefault\s*=\s*(?!None\b)/.test(m[2])) defaulted.add(m[1]);
    }
    if (defaulted.size === 0) continue;
    const schema = readFileSync(schemaPath, "utf-8");
    for (const [field, declaration] of requestFields(schema, /\S/, /\bclass \w+CreateRequest\b/.test(schema) ? /Create(?:Request|Internal)$/ : /CreateRequest$/)) {
      if (!defaulted.has(field)) continue;
      const value = /:[^=]*=\s*([\s\S]*)$/.exec(declaration)?.[1]?.trim();
      const required =
        value === undefined ||
        (/^Field\(/.test(value) && !/\bdefault(?:_factory)?\s*=/.test(value) && /^Field\(\s*(?:\.\.\.|\)|\w+\s*=)/.test(value));
      if (!required) continue;
      issues.add(
        `schemas/${relative}: ${field} is required by the create request (or the CreateInternal the repository takes) but the column has a default ` +
          `(models/${relative}) — a caller that leaves it out, as the table allows, is refused; give the ` +
          "field the column's default in the schema (e.g. `active: bool = True`)",
      );
    }
  }
  return [...issues];
}

/**
 * `active` 열(행을 끄고 켜는 스위치)이 있는 표의 `*UpdateRequest` 는 `active` 를 받는다 — 받지 않으면 API 로는 행을 끌 수 없고,
 * `extra="forbid"` 라 `{"active": false}` 수정은 422 로 거부된다. 기준선의 두 표(llm·agent_prompt)가 그렇다.
 * 측정(decks/harness-history): r133 ledger 의 계약 표가 수정 요청에서 `active` 를 빠뜨려 끄는 수정이 전부 깨졌다 — 보관 53셀 중
 * 발화 2(둘 다 오답), `active` 를 받은 정답 셀 15.
 */
export function checkUpdateCarriesActive(base: string): string[] {
  const issues: string[] = [];
  const modelsDir = join(base, "models");
  const schemasDir = join(base, "schemas");
  if (!existsSync(modelsDir) || !existsSync(schemasDir)) return issues;
  for (const relative of layerFiles(modelsDir)) {
    const schemaPath = join(schemasDir, relative);
    if (!existsSync(schemaPath)) continue;
    if (!/^\s{4}active:\s*Mapped\[/m.test(readFileSync(join(modelsDir, relative), "utf-8"))) continue;
    const schema = readFileSync(schemaPath, "utf-8");
    if (!/\bclass \w+UpdateRequest\b/.test(schema)) continue;
    if (requestFields(schema, /\S/, /UpdateRequest$/).some(([field]) => field === "active")) continue;
    issues.push(
      `schemas/${relative}: the *UpdateRequest has no \`active\`, but models/${relative} has an active column - ` +
        "with extra=\"forbid\" an update that switches the row off is refused, and nothing else can; add " +
        "`active: bool | None = None` as the sibling update requests do",
    );
  }
  return issues;
}

/**
 * 부분 수정은 보낸 필드만 바꾼다 — 레포지터리가 `model_dump(exclude_unset=True)` 로 적용하므로 서비스가
 * `*UpdateInternal` 을 만들 때 요청 필드를 하나씩 옮겨 적으면(`field=data.field`) 보내지 않은 필드도 None 으로 "설정됨"이
 * 되어 그 열을 지운다(NOT NULL 열이면 수정 자체가 깨진다). 측정(decks/harness-history): 한 필드만 보낸 수정이
 * 나머지 열을 None 으로 덮어 NOT NULL 위반으로 실패했다 — 다른 서비스는 모두 `**data.model_dump(exclude_unset=True)` 로 넘긴다.
 */
export function checkUpdateKeepsUnset(base: string): string[] {
  const issues = new Set<string>();
  const servicesDir = join(base, "services");
  if (!existsSync(servicesDir)) return [];
  for (const relative of layerFiles(servicesDir)) {
    const source = readFileSync(join(servicesDir, relative), "utf-8");
    const params = new Set([...source.matchAll(/\b(\w+)\s*:\s*\w*UpdateRequest\b/g)].map((m) => m[1]));
    if (params.size === 0) continue;
    for (const call of source.matchAll(/\b(\w+UpdateInternal)\(/g)) {
      let depth = 1, i = (call.index ?? 0) + call[0].length;
      const start = i;
      for (; i < source.length && depth > 0; i++) {
        if (source[i] === "(") depth++;
        else if (source[i] === ")") depth--;
      }
      const args = source.slice(start, i - 1);
      const copied = [...args.matchAll(/\b(\w+)\s*=\s*(\w+)\.(\w+)\b(?!\s*\()/g)].filter((m) => params.has(m[2]));
      if (copied.length === 0) continue;
      issues.add(
        `services/${relative}: ${call[1]}(${copied.map((m) => `${m[1]}=${m[2]}.${m[3]}`).join(", ")}) copies the update request field by field — ` +
          "every field the caller did not send becomes an explicit None and the repository's exclude_unset update clears that column; " +
          `pass \`**${copied[0][2]}.model_dump(exclude_unset=True)\` instead (backend-domain.md, Service: exclude_unset on update)`,
      );
    }
  }
  return [...issues];
}

/**
 * 레포지터리의 `get`/`update`/`delete` 가 받는 키는 테이블의 기본 키(UUID)다 — `str` 로 받고 안에서 `uuid.UUID(id)` 로
 * 바꾸면 UUID 를 넘기는 호출(서비스·라우터·테스트, 그리고 `created.id`)이 전부 깨진다. 평면 도메인만 보던 `<name>_id: UUID`
 * 검사가 폴더 도메인(`repositories/<domain>/<leaf>.py`)을 건너뛰었다. 측정(decks/harness-history): 폴더 도메인 레포지터리가
 * `get(self, id: str)` 로 받아 `created.id` 를 넘긴 레퍼런스 호출 셋이 `'UUID' object has no attribute 'replace'` 로 깨졌다.
 * 행 자체를 받는 메서드(`update(self, provider: Integration, ...)`)와 자연 키로 찾는 `get(self, isbn: str)` 은 대상이 아니다 —
 * 이름이 `id`·`*_id` 인 키만 본다.
 */
export function checkRepositoryKeyIsUuid(base: string): string[] {
  const issues = new Set<string>();
  const repoDir = join(base, "repositories");
  if (!existsSync(repoDir)) return [];
  for (const relative of layerFiles(repoDir)) {
    const source = readFileSync(join(repoDir, relative), "utf-8");
    for (const m of source.matchAll(/async def (get|update|delete)\(\s*self,\s*((?:\w+_)?id)\s*:\s*(str|int)\b/g)) {
      issues.add(
        `repositories/${relative}: ${m[1]}(self, ${m[2]}: ${m[3]}) — the key is the table's UUID primary key; ` +
          `type it \`${m[2]}: UUID\` and pass it to session.get as is (callers hand over \`row.id\`, a UUID) (backend-domain.md, Repository)`,
      );
    }
  }
  return [...issues];
}

/**
 * 읽기 응답은 행에서 `model_validate(row)` 로 만든다 — 같은 이름 열이 `Mapped[datetime]`(UUID·int·bool·date…)인데 응답 필드가
 * `str` 이면 행을 읽는 모든 호출이 ValidationError 로 깨진다. 응답을 문자열로 직접 만드는 자기 테스트는 이것을 못 본다.
 * 믹스인 열(`AuditMixin` 의 `created_at`·`updated_at`·`version`)도 대조한다. 측정(decks/harness-history): `created_at: str` 인 응답이
 * 행을 읽는 레퍼런스 호출을 전부 깨뜨렸고, 그 셀의 테스트는 응답을 `created_at="2026-01-01T00:00:00"` 으로 지어 초록이었다.
 * 필드마다 `.isoformat()` 으로 옮겨 짓는 `to_read` 도 같은 틈이다(r131 5회차 — 응답을 다시 `to_read` 하는 호출이 str 에서 깨졌다) —
 * 기준선의 `to_read` 는 전부 `model_validate` 한 줄이라 예외를 두지 않는다.
 */
export function checkReadTypeParity(base: string): string[] {
  const issues = new Set<string>();
  const modelsDir = join(base, "models");
  const schemasDir = join(base, "schemas");
  if (!existsSync(modelsDir) || !existsSync(schemasDir)) return [];
  const columnsOf = (source: string): Map<string, string> => {
    const columns = new Map<string, string>();
    for (const m of source.matchAll(/^\s{4}(\w+):\s*Mapped\[([^\]]+)\]/gm)) columns.set(m[1], m[2]);
    return columns;
  };
  const basePath = join(modelsDir, "base.py");
  const mixin = existsSync(basePath) ? columnsOf(/class AuditMixin[^\n]*:\n((?:[ \t].*\n|\n)*)/.exec(readFileSync(basePath, "utf-8"))?.[1] ?? "") : new Map<string, string>();
  const strict = /^(?:datetime|date|UUID|uuid\.UUID|int|bool|float|Decimal)$/;
  const parts = (t: string) => t.split("|").map((x) => x.trim()).filter((x) => x && x !== "None");
  for (const relative of layerFiles(modelsDir)) {
    const schemaPath = join(schemasDir, relative);
    if (relative === "base.py" || !existsSync(schemaPath)) continue;
    const model = readFileSync(join(modelsDir, relative), "utf-8");
    const columns = columnsOf(model);
    if (/\bAuditMixin\b/.test(model)) for (const [k, v] of mixin) if (!columns.has(k)) columns.set(k, v);
    const schema = readFileSync(schemaPath, "utf-8");
    for (const [field, declaration] of requestFields(schema, /\S/, /ReadResponse$/)) {
      const column = columns.get(field);
      if (column === undefined) continue;
      const want = parts(column);
      if (want.length !== 1 || !strict.test(want[0])) continue;
      const annotation = /^\s*\w+\s*:\s*([^=]+?)\s*(?:=|$)/.exec(declaration)?.[1] ?? "";
      const got = parts(annotation);
      if (got.length === 1 && got[0] === "str") {
        issues.add(
          `schemas/${relative}: ${field}: str in the read response, but the column is Mapped[${column}] (models/${relative}) — ` +
            `the sibling responses validate the row as-is (\`to_read = ReadResponse.model_validate\`) and callers re-read a response with to_read, ` +
            `so a str field (or an .isoformat() copy) breaks those reads; type it \`${field}: ${want[0]}\` and build with model_validate`,
        );
      }
    }
  }
  return [...issues];
}

interface NumericBound { column: string; op: ">=" | ">" | "<=" | "<"; value: number }

/**
 * `<column> <op> <number>` clauses of the table's check constraints — the whole
 * body, or each side of an `AND`; `<column> IS NULL OR …` bounds the non-null
 * values, which is what an optional field carries.
 */
function numericBounds(model: string): NumericBound[] {
  const found: NumericBound[] = [];
  for (const check of model.matchAll(/CheckConstraint\(\s*["']([^"']+)["']/g)) {
    const body = check[1].replace(/^\s*\w+\s+IS\s+NULL\s+OR\s+/i, "");
    if (/\bOR\b/i.test(body)) continue;
    for (const clause of body.split(/\s+AND\s+/i)) {
      const m = /^\s*\(?\s*(\w+)\s*(>=|>|<=|<)\s*(-?\d+(?:\.\d+)?)\s*\)?\s*$/.exec(clause);
      if (m) found.push({ column: m[1], op: m[2] as NumericBound["op"], value: Number(m[3]) });
    }
  }
  return found;
}

/** Whether a field's own `ge`/`gt`/`le`/`lt` keeps every value inside the bound. */
function admitsOnly(declaration: string, bound: NumericBound, constants: Map<string, number>): boolean {
  const read = (keyword: string): number | undefined => {
    const m = new RegExp(`\\b${keyword}\\s*=\\s*(-?[\\w.]+)`).exec(declaration);
    if (m === null) return undefined;
    return /^-?\d+(?:\.\d+)?$/.test(m[1]) ? Number(m[1]) : constants.get(m[1]);
  };
  const ge = read("ge"), gt = read("gt"), le = read("le"), lt = read("lt");
  switch (bound.op) {
    case ">=": return (ge !== undefined && ge >= bound.value) || (gt !== undefined && gt >= bound.value);
    case ">": return (ge !== undefined && ge > bound.value) || (gt !== undefined && gt >= bound.value);
    case "<=": return (le !== undefined && le <= bound.value) || (lt !== undefined && lt <= bound.value);
    case "<": return (le !== undefined && le < bound.value) || (lt !== undefined && lt <= bound.value);
  }
}

/** `<column> -> n` for every `mapped_column(String(n))`, module and imported constants resolved. */
function stringColumns(model: string, base: string): Map<string, number> {
  const constants = resolvedConstants(model, base);
  const found = new Map<string, number>();
  for (const match of model.matchAll(
    /^\s+(\w+):\s*Mapped\[[^\]]*\]\s*=\s*mapped_column\(([\s\S]{0,220}?)\)\n/gm,
  )) {
    const sized = /String\((\w+)\)/.exec(match[2]);
    if (sized === null) continue;
    const length = /^\d+$/.test(sized[1]) ? Number(sized[1]) : constants.get(sized[1]);
    if (length !== undefined) found.set(match[1], length);
  }
  return found;
}

/** `NAME = 120` module constants, the form `code-layout` requires for a literal. */
function moduleConstants(source: string): Map<string, number> {
  const found = new Map<string, number>();
  for (const match of source.matchAll(/^(\w+) = (\d+)$/gm)) {
    found.set(match[1], Number(match[2]));
  }
  return found;
}

/**
 * Module constants plus the integer constants imported from another module of
 * the same app (`from app.models.x import CODE_LENGTH`) — a width shared with
 * another table is exactly the form a requirement asks to import, and leaving
 * it unresolved silenced the check on that column (decks/harness-history).
 */
function resolvedConstants(source: string, base: string): Map<string, number> {
  const found = moduleConstants(source);
  for (const match of source.matchAll(/^from app\.([\w.]+) import \(?([^)\n]+)\)?$/gm)) {
    const path = join(base, `${match[1].replaceAll(".", "/")}.py`);
    if (!existsSync(path)) continue;
    const there = moduleConstants(readFileSync(path, "utf-8"));
    for (const name of match[2].split(",")) {
      const [imported, local] = name.trim().split(/\s+as\s+/);
      const value = there.get(imported);
      if (value !== undefined && !found.has(local ?? imported)) found.set(local ?? imported, value);
    }
  }
  return found;
}

/**
 * Every field of the given type of every request class, with the declaration it
 * carries — including the fields it inherits from a base class of the same file
 * and does not redeclare, since those reach the column with no bound at all.
 */
function requestFields(schema: string, type: RegExp, requests = /(?:Create|Update)Request$/): Array<[string, string]> {
  const classes = new Map<string, { bases: string[]; fields: Array<[string, string]> }>();
  for (const block of schema.matchAll(/class (\w+)\(([^)]*)\):([\s\S]*?)(?=\nclass |$(?![\s\S]))/g)) {
    classes.set(block[1], { bases: block[2].split(",").map((b: string) => b.trim()), fields: classFields(block[3], type) });
  }
  const fieldsOf = (name: string, seen: Set<string>): Map<string, string> => {
    const own = classes.get(name);
    const fields = new Map<string, string>();
    if (own === undefined || seen.has(name)) return fields;
    seen.add(name);
    for (const parent of own.bases) for (const [field, declaration] of fieldsOf(parent, seen)) fields.set(field, declaration);
    for (const [field, declaration] of own.fields) fields.set(field, declaration);
    return fields;
  };
  const found: Array<[string, string]> = [];
  for (const name of classes.keys()) {
    if (requests.test(name)) found.push(...fieldsOf(name, new Set()));
  }
  return found;
}

/** The fields of the given type a class body declares, each with its whole declaration. */
function classFields(body: string, type: RegExp): Array<[string, string]> {
  const found: Array<[string, string]> = [];
  let pending = "";
  for (const line of body.split("\n")) {
    if (/^\S/.test(line) && line.trim() !== "") break;
    pending = pending === "" ? line : `${pending} ${line.trim()}`;
    if (countParens(pending) > 0) continue;
    const declaration = pending;
    pending = "";
    const field = /^\s{4}(\w+)\s*:\s*([^\n=]+)/.exec(declaration);
    if (field === null || field[1] === "model_config") continue;
    if (!type.test(field[2])) continue;
    found.push([field[1], declaration]);
  }
  return found;
}

/** Unclosed parentheses in an accumulated declaration. */
function countParens(text: string): number {
  return (text.match(/\(/g) ?? []).length - (text.match(/\)/g) ?? []).length;
}

/** `<column> IN ('A', 'B')` check constraints, as `[column, values]`. */
function closedValueSets(source: string): Array<[string, string[]]> {
  const sets: Array<[string, string[]]> = [];
  for (const match of source.matchAll(/CheckConstraint\s*\(/g)) {
    const argument = parenthesized(source, match[0].length + match.index - 1);
    if (argument === null) continue;
    // The expression may be split across adjacent string literals.
    const expression = [...argument.matchAll(/"([^"]*)"/g)].map((part) => part[1]).join(" ");
    const column = /^\s*(\w+)\s+IN\s*\(/.exec(expression);
    if (column === null) continue;
    sets.push([column[1], [...expression.matchAll(/'([^']+)'/g)].map((value) => value[1])]);
  }
  return sets;
}

/** From an opening `(` to its match. */
function parenthesized(source: string, open: number): string | null {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "(") depth += 1;
    else if (source[index] === ")") {
      depth -= 1;
      if (depth === 0) return source.slice(open, index + 1);
    }
  }
  return null;
}

/** Every `<column>: <annotation>` declared as a class field in the schema. */
function fieldAnnotations(schema: string, column: string): string[] {
  return [...schema.matchAll(new RegExp(`^\\s+${column}\\s*:\\s*([^\n=]+)`, "gm"))].map(
    (match) => match[1].trim().replace(/,$/, ""),
  );
}

/**
 * The values an annotation admits, or `null` when it admits any string.
 *
 * Resolves the three forms this repository uses: an inline `Literal[...]`, a
 * module-level alias assigned to one (`ResponseFormat = Literal["JSON", "XML"]`),
 * and an alias **imported** from the module that produces the values.
 *
 * The import form is not a loophole, it is the point: a vocabulary is spelled
 * once. `integration_call`'s verbs and outcomes are decided in
 * `core/integration.py`, where the literals are actually written, so the schema
 * imports them instead of restating them — and a check that only looked in the
 * schema file would have called that correct code a violation and pushed the
 * author into duplicating the set.
 */
function literalValues(schema: string, annotation: string, appBase: string): Set<string> | null {
  // A facets response answers the vocabulary itself - `list[ReportKind]` - and
  // that is the set kept, not a set widened: the element type is what a reader
  // switches on, so the list wrapper is read through.
  const listed = /^list\[([\s\S]+)\]$/.exec(annotation.trim());
  if (listed !== null) return literalValues(schema, listed[1], appBase);
  const bare = annotation.replace(/\|\s*None/, "").trim();
  const inline = /^Literal\[([\s\S]*)\]$/.exec(bare);
  if (inline !== null) return literalMembers(inline[1]);
  if (!/^[A-Z]\w*$/.test(bare)) return null;

  const local = new RegExp(`^${bare}\\s*=\\s*Literal\\[([\\s\\S]*?)\\]`, "m").exec(schema);
  if (local !== null) return literalMembers(local[1]);

  const imported = importedFrom(schema, bare);
  if (imported === null) return null;
  const module = join(appBase, `${imported.module.split(".").join("/")}.py`);
  if (!existsSync(module)) return null;
  const source = readFileSync(module, "utf-8");
  const alias = new RegExp(`^${imported.remoteName}\\s*=\\s*Literal\\[([\\s\\S]*?)\\]`, "m").exec(source);
  return alias === null ? null : literalMembers(alias[1]);
}

/** The quoted members of a `Literal[...]` body. */
function literalMembers(body: string): Set<string> {
  return new Set([...body.matchAll(/"([^"]+)"/g)].map((match) => match[1]));
}

/**
 * The `app.`-relative module a name is imported from, and the name it had
 * there — `import CallOutcome as OutcomeVocabulary` binds the local name to a
 * remote one, and resolving the local name in the remote module finds nothing.
 * Measured: the rename alone turned a correct schema into a "widens" report.
 */
function importedFrom(schema: string, name: string): { module: string; remoteName: string } | null {
  // 괄호로 감싼 여러 줄 import 도 읽는다 — ruff 가 긴 import 를 그렇게 감싸고, 한 줄만 읽던 판은 그 이름을 못 찾아 오탐을 냈다
  // (decks/harness-history, 원장 작업).
  for (const match of schema.matchAll(/^from\s+app\.([\w.]+)\s+import\s+(?:\(([^)]*)\)|([^\n(]*))/gm)) {
    for (const item of (match[2] ?? match[3]).replace(/#[^\n]*/g, "").split(/[,\n]/)) {
      const bound = /^\s*(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(item);
      if (bound === null) continue;
      if ((bound[2] ?? bound[1]) === name) return { module: match[1], remoteName: bound[1] };
    }
  }
  return null;
}

/**
 * Domains that own more than one model file — a multi-table aggregate, checked
 * by its own file-shape hooks (check-backend-model-files,
 * check-backend-repository-files) and, when one exists, its dedicated
 * configuration hook, never by the generic single-resource CRUD template every
 * other hook in this file assumes.
 *
 * **Structural, not named.** Hardcoding a domain's name to skip it is what
 * broke three times in one session when `integration.py` became five files:
 * `check-backend-transaction`'s own `file !== "integration.py"` filter,
 * `check-backend-tests`'s own `Set(["integration"])`, and this file's earlier
 * `name === "integration"` skip all stopped matching anything the day the
 * split landed, because none of them asked "does this domain own more than one
 * file" — they asked "is this domain literally named integration". A domain
 * discovered this way needs no update when the next aggregate is split; a
 * hardcoded name needs one every time, silently, until someone happens to
 * touch that exact domain again.
 *
 * Measured two ways, because the aggregate has two shapes: several model files
 * (the folder), or one flat file declaring several tables — the shape a domain
 * has before its folder move, and the shape the sandbox baseline keeps.
 */
export function aggregateDomains(): Set<string> {
  const base = join(projectRoot, "backend", "app");
  const serviceDir = join(base, "services");
  if (!existsSync(join(base, "models")) || !existsSync(serviceDir)) return new Set();

  const result = new Set<string>();
  for (const name of listDomains(serviceDir)) {
    if (ownedModelFiles(name).length > 1 || ownedTableCount(name) > 1) result.add(name);
  }
  return result;
}

/**
 * The model files one domain owns, in either shape:
 *
 * - `models/<domain>/*.py` - a folder, required once a domain owns more than
 *   one table (`backend-model-files.md`). The file inside is named after its
 *   table with the domain prefix dropped, so `integration/provider.py` maps
 *   `integration_provider`.
 * - `models/<domain>.py`, or the flat `models/<domain>_*.py` a domain has
 *   while it is being moved into a folder.
 *
 * Returned as paths relative to `models/`, because a caller that only ever saw
 * bare filenames was the reason the folder move went unnoticed: five files
 * moved one directory down, `readdirSync` stopped matching them, and every
 * aggregate check silently reported success on nothing.
 */
export function ownedModelFiles(domain: string): string[] {
  const modelDir = join(projectRoot, "backend", "app", "models");
  if (!existsSync(modelDir)) return [];

  const folder = join(modelDir, domain);
  if (existsSync(folder) && statSync(folder).isDirectory()) {
    return readdirSync(folder)
      .filter((f: string) => f.endsWith(".py") && f !== "__init__.py")
      .map((f: string) => `${domain}/${f}`);
  }

  // layer-flat-ok: the folder shape is handled above; this is the flat fallback,
  // matching `<domain>.py` and `<domain>_*.py` at the layer root by construction.
  return readdirSync(modelDir).filter(
    (f: string) => f === `${domain}.py` || (f.startsWith(`${domain}_`) && f.endsWith(".py")),
  );
}

/**
 * `__tablename__` declarations across the model files one domain owns — the
 * other half of the aggregate measure. A flat `models/<domain>.py` that maps
 * four tables is exactly as much an aggregate as four files in a folder, and
 * the singular one-table templates fit it exactly as badly.
 */
export function ownedTableCount(domain: string): number {
  const modelDir = join(projectRoot, "backend", "app", "models");
  let count = 0;
  for (const file of ownedModelFiles(domain)) {
    const source = readFileSync(join(modelDir, file), "utf-8");
    count += (source.match(/^\s*__tablename__\s*=/gm) ?? []).length;
  }
  return count;
}

/** Domain names, from the layer that decides a domain exists: `services/`. */
export function listDomains(serviceDir: string): string[] {
  if (!existsSync(serviceDir)) return [];
  const names: string[] = [];
  for (const entry of readdirSync(serviceDir, { withFileTypes: true })) {
    if (entry.name === "__init__.py" || entry.name === "__pycache__") continue;
    if (entry.isDirectory()) names.push(entry.name);
    else if (entry.name.endsWith(".py")) names.push(entry.name.replace(".py", ""));
  }
  return names;
}

/** True when `stem` (a filename minus `.py`) belongs to a multi-file domain. */
export function belongsToAggregateDomain(stem: string, aggregates: Set<string>): boolean {
  for (const domain of aggregates) {
    if (stem === domain || stem.startsWith(`${domain}_`)) return true;
  }
  return false;
}


/**
 * One domain's source in a layer, as a single string: the file when the layer
 * holds `<domain>.py`, the concatenation of `<domain>/*.py` when the domain has
 * grown into a folder.
 *
 * Concatenating is what makes the split invisible to a content check. The
 * alternative - picking one file - is how a check starts reading half a
 * contract and passing: `schemas/integration/provider.py` alone has no
 * `IntegrationSecretCreateRequest`, and the domain's schema contract is the
 * whole folder.
 */
export function readLayerSource(layerDir: string, domain: string): string | null {
  const file = join(layerDir, `${domain}.py`);
  if (existsSync(file)) return readFileSync(file, "utf-8");

  const folder = join(layerDir, domain);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) return null;
  return readdirSync(folder)
    .filter((f: string) => f.endsWith(".py") && f !== "__init__.py")
    .sort()
    .map((f: string) => readFileSync(join(folder, f), "utf-8"))
    .join("\n");
}

/**
 * Absolute paths of the files one domain owns in a layer - the folder's
 * contents, or the flat `<domain>.py` / `<domain>_*.py` files.
 */
export function listDomainLayerFiles(layerDir: string, domain: string): string[] {
  if (!existsSync(layerDir)) return [];

  const folder = join(layerDir, domain);
  if (existsSync(folder) && statSync(folder).isDirectory()) {
    return readdirSync(folder)
      .filter((f: string) => f.endsWith(".py") && f !== "__init__.py")
      .sort()
      .map((f: string) => join(folder, f));
  }

  return readdirSync(layerDir)
    .filter((f: string) => f === `${domain}.py` || (f.startsWith(`${domain}_`) && f.endsWith(".py")))
    .sort()
    .map((f: string) => join(layerDir, f));
}

/**
 * A layer must not hold both `<domain>.py` and `<domain>/` for the same domain.
 *
 * Measured: with `models/user.py` and `models/user/extra.py` both present,
 * every check passed. `ownedModelFiles()` answers with the folder and stops
 * looking, so the flat file's table was invisible - the exact shape a
 * half-finished move leaves behind, and the one state where "which files does
 * this domain own" has two answers.
 */
export function checkLayerOwnership(layerDir: string, layerLabel: string): string[] {
  if (!existsSync(layerDir)) return [];
  const issues: string[] = [];
  for (const entry of readdirSync(layerDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === "__pycache__") continue;
    if (!existsSync(join(layerDir, `${entry.name}.py`))) continue;
    issues.push(
      `${layerLabel}/: ${entry.name} owns both ${entry.name}.py and ${entry.name}/ - ` +
        "a domain lives in one or the other; finish the move and delete the flat file",
    );
  }
  return issues;
}

/**
 * The type a class body writes for its `id` field, or `null` when it has no such line.
 *
 * "does not expose id: UUID" was the whole message whether the class had no `id` or had one
 * of another type, and a UUID spelled through its module (`uuid.UUID`, as the model file
 * spells it) read as missing too - measured: the same line came back again and again in a
 * session whose schema carried that field all along. A prose line (`id: the row's key`) is
 * no field.
 */
export function schemaWritesReadId(content: string): boolean {
  return content.includes("id: UUID") || /^\s+id:\s*uuid\.UUID\b/m.test(content);
}

export function declaredIdType(body: string): string | null {
  return /^\s+id:\s*([A-Za-z_][\w.]*(?:\[.*\])?(?:\s*\|\s*[\w.]+)*)\s*(?:[=#].*)?$/m.exec(body)?.[1] ?? null;
}

export function checkDomainStructure(): string[] {
  const issues: string[] = [];
  const base = join(projectRoot, "backend", "app");
  const modelDir = join(base, "models");
  const schemaDir = join(base, "schemas");
  const repoDir = join(base, "repositories");
  const serviceDir = join(base, "services");
  const routerDir = join(base, "routers");
  const mainPy = join(base, "main.py");
  const envPy = join(projectRoot, "backend", "alembic", "env.py");

  if (!existsSync(modelDir)) {
    issues.push("backend/app/models/ directory not found");
    return issues;
  }

  // No layer may answer "which files does this domain own" two ways at once.
  for (const [dir, label] of [
    [modelDir, "models"],
    [schemaDir, "schemas"],
    [repoDir, "repositories"],
    [serviceDir, "services"],
  ] as const) {
    issues.push(...checkLayerOwnership(dir, label));
  }

  // A domain is a 5-layer stack, and the layer that decides one exists is the
  // service. Discovery used to enumerate **model files**, which made a table
  // and a domain the same thing - so `integration` had to be skipped by name,
  // and the moment one table moved to its own file the checker demanded a
  // router, a schema and a service for `integration_secret`.
  //
  // One table per model file is the table rule (`backend-model-files.md`), and
  // a domain that owns several of them keeps them in `models/<domain>/`. Both
  // shapes are read through `ownedModelFiles()` so this checker, the aggregate
  // predicate, and the file-shape hooks cannot disagree about what a domain
  // owns - they disagreed once already, and the answer was silence.
  const modelFiles: string[] = layerFiles(modelDir);

  // File naming: lower snake case, because a model file is named after its
  // table (minus the domain prefix when it sits in the domain's folder).
  for (const modelFile of modelFiles) {
    const name = modelFile.replace(/^.*\//, "").replace(".py", "");
    if (!/^[a-z][a-z0-9_]*$/.test(name)) {
      issues.push(
        `${modelFile}: model filename must be lower snake case - it is named after ` +
          "the table it maps (backend-model-files.md)",
      );
    }
  }

  const domains: string[] = listDomains(serviceDir);

  const repoFiles: string[] = existsSync(repoDir) ? layerFiles(repoDir) : [];

  for (const name of domains) {
    const cls = pascalCase(name);

    const owned = ownedModelFiles(name);
    if (owned.length === 0) {
      issues.push(
        `${name}: services layer exists but no model file ` +
          `(models/${name}.py, models/${name}/*.py, or models/${name}_*.py)`,
      );
      continue;
    }
    const modelFile = owned.includes(`${name}.py`) ? `${name}.py` : owned.sort()[0];
    // A model file per table (backend-model-files.md), so a domain's repository
    // side is not required to be exactly `repositories/<name>.py` either - only
    // that at least one file exists for it, in the folder when there are
    // several (`backend-repository-files.md`).
    const ownedRepos = repoFiles.filter(
      (file: string) =>
        file === `${name}.py` || file.startsWith(`${name}_`) || file.startsWith(`${name}/`),
    );
    // The singular templates below (model class == domain name, repository's
    // 7-method shape) describe one table's worth of CRUD. A domain that owns
    // several files — several tables, several repositories — is checked by its
    // own file-shape hooks (check-backend-model-files,
    // check-backend-repository-files) and its dedicated configuration hook when
    // one exists; running the singular template against an arbitrarily chosen
    // file here is what let `models/integration_call.py` satisfy `model class
    // "Integration" not found` by prefix coincidence (`IntegrationCall` starts
    // with `Integration`) before this gate existed.
    // The aggregate is measured, never named (see aggregateDomains): several
    // model files, or one flat file declaring several tables. Either shape puts
    // the domain outside the one-table templates below.
    const isAggregate = owned.length > 1 || ownedTableCount(name) > 1;
    const isSingleFileDomain = !isAggregate && owned.length === 1 && owned[0] === `${name}.py`;
    const isSingleRepoDomain = !isAggregate && ownedRepos.length === 1 && ownedRepos[0] === `${name}.py`;

    // Data chain: model → schema → repository → service. Router is OPTIONAL —
    // a domain may be internal-only (batch jobs) or exposed via a custom
    // router (auth). When a router exists, its content is validated below.
    //
    // 완성도 요구는 **의존 방향으로만** 건다(사용자 지적 + 실측). 도메인 발견 자체가
    // services/ 앵커라서 모델만(또는 모델+스키마만) 있는 상태는 도메인으로 잡히지 않는다 — 작업의
    // 첫 걸음에서 마지막 걸음을 요구하지 않는다. 여기 도달한 도메인은 서비스(또는 라우터)가 이미
    // 섰으므로 그 하류가 상류(schema·repository)를 요구한다. 완성 시점의 계약은 그대로다.
    const routerPath = join(routerDir, `${name}.py`);
    const hasRouter = existsSync(routerPath);
    const anchor = hasRouter ? "routers" : "services";
    const schemaSource = readLayerSource(schemaDir, name);
    if (schemaSource === null) {
      issues.push(
        `${name}: ${anchor} layer exists but schema layer is missing ` +
          `(schemas/${name}.py or schemas/${name}/*.py)`,
      );
    }
    if (ownedRepos.length === 0) {
      issues.push(
        `${name}: ${anchor} layer exists but repository layer is missing ` +
          `(repositories/${name}.py, repositories/${name}/*.py, or repositories/${name}_*.py)`,
      );
    }
    if (readLayerSource(serviceDir, name) === null) {
      // premature-ok: services/ 가 이 도메인을 선언했는데 읽을 소스가 없다 — 어느 단계에서든 결함이다.
      issues.push(`${name}: missing service file (services/${name}.py or services/${name}/*.py)`);
    }

    // --- Validate file contents ---

    const modelPath = join(modelDir, modelFile);
    const modelContent = readFileSync(modelPath, "utf-8");

    if (isSingleFileDomain) {
      // Model: should have Base, AuditMixin, UUID id, name/description
      if (!modelContent.includes("AuditMixin")) {
        issues.push(`${name}: model missing AuditMixin`);
      }
      if (!modelContent.includes("class " + cls)) {
        issues.push(`${name}: model class "${cls}" not found`);
      }
      if (!modelContent.includes("Mapped[uuid.UUID]")) {
        issues.push(`${name}: model id must be Mapped[uuid.UUID] (UUID primary key)`);
      }
      if (!modelContent.includes("default=uuid4")) {
        issues.push(`${name}: model id missing default=uuid4`);
      }
      if (!modelContent.includes("mapped_column")) {
        issues.push(`${name}: model missing mapped_column`);
      }
      if (!new RegExp(`__tablename__ = "${name}"`).test(modelContent)) {
        issues.push(`${name}: ${modelFile} must declare __tablename__ "${name}"`);
      }
    }

    // Schema: should have 6 classes, extra="forbid"
    // Naming convention: XBase, XCreateRequest, XCreateInternal, XReadResponse,
    // XUpdateRequest, XUpdateInternal (Request/Response suffixes).
    if (schemaSource !== null) {
      const schemaContent = schemaSource;
      /**
       * The class family, which is the domain's own name **or a leaf's**.
       *
       * A single-file domain has one entity, so the family is `<Domain>*`. A
       * folder domain need not: `library` is sibling tables with no root
       * between them (`LibraryTitle*`, `LibraryHolding*`), and demanding
       * `LibraryBase` would invent an entity nothing stores. `integration` passes
       * either way — its aggregate root happens to carry the domain's own name
       * while `IntegrationSecret*` and `IntegrationOperation*` are leaves — and
       * that coincidence is what made "one domain, one root" look like a rule.
       *
       * The domain's own name stays in the list for the root that may exist —
       * `integration/provider.py` declares `IntegrationCreateRequest`, not
       * `IntegrationProviderCreateRequest` — so both shapes pass and neither is
       * mandatory.
       */
      /**
       * A `<Family>Base` is the promise of a CRUD family, and the other five
       * are the rest of it.
       *
       * The family's name is the domain's own or a leaf's: `integration/
       * provider.py` declares `Integration*` while `library` — sibling tables
       * with no root between them — declares `LibraryTitle*` and
       * `LibraryHolding*` and no bare `Library*` at all. Nested aggregates carry only
       * what they need (`IntegrationSecretCreateRequest` with no `Base`), and
       * the `Base` is exactly what tells the two apart.
       *
       * Checked per file, because a family is complete or it is not: against the
       * folder's concatenated text a sibling's `<Domain><Leaf>UpdateInternal`
       * answered for another leaf that had lost its own - measured,
       * on a planted deletion this check reported nothing.
       */
      const suffixes = [
        "CreateRequest",
        "CreateInternal",
        "ReadResponse",
        "UpdateRequest",
        "UpdateInternal",
      ];
      /**
       * A derived table (`Derivation` of a derive job, rule://backend-ledger)
       * is read-only over HTTP - the derive job rewrites it whole every
       * night - so its family is `Base` + `ReadResponse` and nothing else: a
       * Create or Update request there is a promise the next rebuild breaks.
       * A ledger declares no family at all (its schema is `Mutable`, `Base`
       * and `CreateRequest.from_record`, the shape the sync validates with).
       */
      const derivedTables = derivedTablesOf(base, name);
      const ledgerLeaves = ledgerTablesOf(base, name);
      let complete = 0;
      // 가족이 하나도 없을 때 문구가 낼 정확한 이름 — 검사한 첫 엔티티 파일과 그 파일의 이름으로 계산한다.
      // 예전 문구는 "도메인 이름 또는 leaf 이름" 이라는 틀만 말해 세션이 실제로 쓸 클래스 이름을 몰랐다.
      let owed: { where: string; names: string[] } | null = null;
      for (const [leaf, source] of schemaLeafSources(schemaDir, name)) {
        if (leaf !== null && ledgerLeaves.includes(leaf)) continue;
        const families = leaf === null ? [cls] : [cls, `${cls}${pascalCase(leaf)}`];
        const where = leaf === null ? `schemas/${name}.py` : `schemas/${name}/${leaf}.py`;
        const wanted = leaf !== null && derivedTables.includes(leaf) ? ["ReadResponse"] : suffixes;
        if (owed === null && wanted === suffixes) {
          const family =
            families.find((candidate) => new RegExp(`class\\s+${candidate}Base\\b`).test(source)) ??
            families[families.length - 1];
          owed = { where, names: ["Base", ...suffixes].map((suffix) => family + suffix) };
        }
        for (const family of families) {
          if (!new RegExp(`class\\s+${family}Base\\b`).test(source)) continue;
          const missing = wanted.filter(
            (suffix) => !new RegExp(`class\\s+${family}${suffix}\\b`).test(source),
          );
          if (missing.length === 0) complete += 1;
          else {
            issues.push(
              `${name}: ${where} declares ${family}Base but not ` +
                missing.map((suffix) => `${family}${suffix}`).join(", "),
            );
          }
        }
      }
      if (complete === 0) {
        const target = owed ?? {
          where: `schemas/${name}.py`,
          names: ["Base", ...suffixes].map((suffix) => cls + suffix),
        };
        issues.push(
          `${name}: no schema declares a complete class family - declare ` +
            `${target.names.map((className) => `class ${className}`).join(", ")} in ${target.where}`,
        );
      }

      // Every Read response exposes the optimistic-lock revision its caller holds:
      // a client that cannot see `version` cannot know which row it edited, and
      // its next write is either a blind overwrite or a 409 it cannot explain.
      // Stated for every table in backend-table-design.md; enforced only for
      // `integration` until a planted omission on a ledger stayed green.
      for (const [leaf, source] of schemaLeafSources(schemaDir, name)) {
        for (const declaration of source.matchAll(
          /^class\s+(\w+ReadResponse)\((BaseModel|\w+)\):\n((?:[ \t].*\n|\n)*)/gm,
        )) {
          // A read that extends another read (`LibraryTitleDetailReadResponse(LibraryTitleReadResponse)`)
          // inherits the revision and the identity with the rest of the row.
          if (declaration[2].endsWith("ReadResponse")) continue;
          // A composition of reads - every field another `*ReadResponse` or a list
          // of them (`LibraryTitleHoldingsReadResponse { holdings: list[...] }`) -
          // is not a row and holds no revision; the rows inside carry their own.
          const fields = [...declaration[3].matchAll(/^\s+(\w+):\s*([^=\n]+?)\s*(?:=|$)/gm)]
            .filter((f) => f[1] !== "model_config")
            .map((f) => f[2]);
          if (fields.length > 0 && fields.every((f) => /^(?:list\[)?\w+ReadResponse\]?$/.test(f))) continue;
          const where = leaf === null ? `schemas/${name}.py` : `schemas/${name}/${leaf}.py`;
          // 이 블록의 두 문구는 쓸 줄을 말한다 — 결과만 말하던 문구에 세션이 고칠 곳을 찾지 못하고 같은 위반을 되풀이했다.
          if (!/^\s+version:\s*int\b/m.test(declaration[3])) {
            issues.push(
              `${name}: ${where}: ${declaration[1]} does not expose version: int - the ` +
                "optimistic-lock revision is part of every Read response (backend-table-design.md); " +
                `add the field line \`version: int\` in the body of ${declaration[1]} itself`,
            );
          }
          // A row read carries the row's identity beside its revision: a nested read
          // that dropped `id` left the client keying table rows by their words, and
          // two clauses spelled alike kept a stale row on every page (measured).
          if (!/^\s+id:\s*(?:uuid\.)?UUID\b/m.test(declaration[3])) {
            const written = declaredIdType(declaration[3]);
            issues.push(
              written === null
                ? `${name}: ${where}: ${declaration[1]} does not expose id: UUID - a row read carries ` +
                    "its identity, or the client has nothing but the row's words to key it by; add the " +
                    `field line \`id: UUID\` in the body of ${declaration[1]} itself (from uuid import UUID)`
                : `${name}: ${where}: ${declaration[1]} writes its id as \`id: ${written}\` - the line this ` +
                    "check reads is `id: UUID` (from uuid import UUID): a row read carries its identity under " +
                    `the row's own type; rewrite that line in the body of ${declaration[1]}`,
            );
          }
        }
      }

      // Per class, not per file: one new schema class without extra="forbid"
      // silently accepts unknown request fields while its siblings reject them.
      for (const declaration of schemaContent.matchAll(
        /^class\s+(\w+)\((?:BaseModel|\w+)\):\n((?:[ \t].*\n|\n)*)/gm,
      )) {
        const [, className, classBody] = declaration;
        if (!/model_config\s*=\s*ConfigDict\(/.test(classBody)) continue;
        // 아래 네 문구는 쓸 형태를 말한다 — 짧은 진단만 있던 문구에 세션이 고칠 형태를 찾지 못했다.
        if (!/extra=["']forbid["']/.test(classBody)) {
          issues.push(
            `${name}: schema class ${className} missing extra="forbid" — add extra="forbid" to its ` +
              "model_config = ConfigDict(...)",
          );
        }
      }
      if (!schemaContent.includes("from_attributes=True")) {
        issues.push(
          `${name}: schema Read missing from_attributes=True — give the ReadResponse ` +
            '`model_config = ConfigDict(from_attributes=True, extra="forbid")`',
        );
      }
      if (!schemaContent.includes("def to_read(") || !schemaContent.includes("def to_read_list(")) {
        issues.push(
          `${name}: schema missing to_read()/to_read_list() helpers — add module functions ` +
            "`def to_read(row: <Model>) -> <X>ReadResponse` and " +
            "`def to_read_list(rows: list[<Model>]) -> list[<X>ReadResponse]` at the end of the schema file",
        );
      } else if (!/def to_read_list\([^)]*\)\s*->\s*list\[/.test(schemaContent)) {
        // 헬퍼의 모양까지 본다 — 측정(decks/harness-history): 이름만 보던 동안 `to_read_list(items, total) -> <X>ReadList` 처럼
        // 총계를 받아 봉투를 돌려주는 판이 통과했고, 그 셀은 서비스까지 응답 모델을 돌려주게 바뀌어 오답이 됐다(보관 셀 둘).
        issues.push(
          `${name}: schema to_read_list() does not return \`list[<X>ReadResponse]\` — its shape is ` +
            "`def to_read_list(rows: list[<Model>]) -> list[<X>ReadResponse]`: the rows the service returned go in, one " +
            "ReadResponse each comes out. The page and its total are the router's (`Page(items=to_read_list(...), total=...)`)",
        );
      }
      // `uuid.UUID` is the model file's spelling of the same type; a Read that copies it has its id.
      if (!schemaWritesReadId(schemaContent)) {
        issues.push(`${name}: schema Read missing id: UUID — add the field line \`id: UUID\` to the ReadResponse`);
      }
    }

    // Repository: should have 7 methods, UUID id params — the single-table
    // template. A domain with several repository files is checked structurally
    // by check-backend-repository-files instead (backend-repository-files.md).
    const repoPath = join(repoDir, `${name}.py`);
    if (isSingleRepoDomain && existsSync(repoPath)) {
      const repoContent = readFileSync(repoPath, "utf-8");
      const methods = ["async def get", "async def list", "async def create", "async def update", "async def delete", "def __init__"];
      for (const method of methods) {
        if (!repoContent.includes(method)) {
          issues.push(`${name}: repository missing method "${method.replace("async def ", "").replace("def ", "")}"`);
        }
      }
      if (!repoContent.includes(`${name}_id: UUID`)) {
        issues.push(`${name}: repository id params must be typed UUID (${name}_id: UUID)`);
      }
    }

    // Service: should have session.begin() transaction management and NotFoundError
    const servicePath = join(serviceDir, `${name}.py`);
    if (existsSync(servicePath)) {
      const serviceContent = readFileSync(servicePath, "utf-8");
      if (!serviceContent.includes("session.begin()")) {
        issues.push(`${name}: service missing session.begin() transaction management`);
      }
      if (!serviceContent.includes("NotFoundError")) {
        issues.push(`${name}: service missing NotFoundError`);
      }
      if (!serviceContent.includes(`${name}_id: UUID`)) {
        issues.push(`${name}: service id params must be typed UUID (${name}_id: UUID)`);
      }
      if (!serviceContent.includes("exclude_unset=True")) {
        issues.push(`${name}: service update must use exclude_unset=True`);
      }
      // `updated_at` belongs to the repository, set before its flush. A service
      // assignment lands after the flush and costs a second UPDATE, which bumps
      // the optimistic-lock version twice per request.
      if (/\.updated_at\s*=/.test(serviceContent)) {
        issues.push(
          `${name}: service must not assign updated_at — set it in the repository ` +
            "before flush (a post-flush assignment costs a second UPDATE and version bump)",
        );
      }
    }

    // Router: the CRUD template has 5 endpoints and UUID path params. A
    // **ledger domain** - one whose tables a provider job replaces feed by feed
    // (a `Feed` of `app/batch/sync_<domain>_ledger_<table>.py`) - is read-only instead: a row
    // written by hand is compared against the provider's record on the next
    // pass and overwritten, so a write endpoint there is a lie the sync corrects
    // nightly. The check refuses the write verbs rather than requiring them.
    if (hasRouter) {
      const routerContent = readFileSync(routerPath, "utf-8");
      const ledgerTables = ledgerTablesOf(base, name);
      const ledger = ledgerTables.length > 0;
      if (ledger) {
        // Per table, not per domain: a domain may hold a ledger beside a table
        // people edit. A route is held to the table its first path segment
        // names (`/title/` -> `title`). A ledger has no route at
        // all - it is the provider's copy, and what the API serves is the
        // derived table rebuilt off it (rule://backend-ledger); a derived
        // table refuses the write verbs, since the derive job rewrites it
        // whole every night.
        const derived = derivedTablesOf(base, name);
        for (const route of routeHeads(routerContent)) {
          const leaf = route.path.split("/").filter((p: string) => p !== "" && !p.startsWith("{"))[0];
          const table = leaf === undefined ? name : leaf.replace(/-/g, "_");
          if (ledgerTables.includes(table)) {
            issues.push(
              `${name}: ${route.verb.toUpperCase()} ${route.path} serves the ${table} ledger - a ledger is ` +
                "the provider's copy and has no route; the API reads the derived table rebuilt off it",
            );
            continue;
          }
          if (route.verb !== "get" && derived.includes(table)) {
            issues.push(
              `${name}: ${route.verb.toUpperCase()} ${route.path} writes the derived ${table} table - the ` +
                "derive job rewrites it whole every night and a hand-written row is gone by morning",
            );
          }
        }
      } else {
        if (!routerContent.includes("@router.post")) {
          issues.push(`${name}: router missing POST endpoint`);
        }
        // update 메서드는 스키마 의미가 정한다(PATCH=부분 갱신 / PUT=전체 교체) — 어느 쪽인지의
        // 판정은 check-backend-api-http 의 expectedUpdateMethod 소관이고, 여기서는 존재만 본다.
        if (!routerContent.includes("@router.patch") && !routerContent.includes("@router.put")) {
          issues.push(`${name}: router missing update endpoint (PATCH or PUT — the verb follows the update schema, rule://backend-api-http)`);
        }
        if (!routerContent.includes("@router.delete")) {
          issues.push(`${name}: router missing DELETE endpoint`);
        }
      }
      if (!routerContent.includes("@router.get")) {
        issues.push(`${name}: router missing GET endpoint`);
      }
      // A flat domain's row is `<name>_id`; a folder domain's row belongs to a
      // leaf, and `library_id` would name none of `library`'s tables. The service
      // already spells it `library_title_id`, so the router matches.
      const idParam = new RegExp(`\\b${name}(?:_[a-z0-9_]+)?_id: UUID`);
      // Only where a path carries an id: a ledger that publishes its page and
      // nothing by id has no parameter to type.
      const hasIdPath = routeHeads(routerContent).some((head) => head.path.includes("{"));
      if (hasIdPath && !idParam.test(routerContent)) {
        issues.push(
          `${name}: router path params must be typed UUID (${name}_id: UUID, or ` +
            `${name}_<leaf>_id: UUID on a folder domain)`,
        );
      }
      if (!routerContent.includes(`prefix="/${name}"`)) {
        issues.push(`${name}: router prefix must be "/${name}" (lowercase domain name)`);
      }
    }

    // Env: every one of the domain's model files must be imported. Per file, not
    // per domain: a table nobody imports is absent from the metadata, so
    // autogenerate writes an empty migration and the table never exists.
    if (existsSync(envPy)) {
      const envContent = readFileSync(envPy, "utf-8");
      for (const file of owned) {
        // `integration/provider.py` is the module `integration.provider`: the
        // folder is a package, so the import path carries a dot, not a slash.
        // `[\w(]` accepts the parenthesized multi-line form a four-table flat
        // module imports with — `import (` is as much a registration as `import X`.
        const module = file.replace(/\.py$/, "").split("/").join(".");
        if (!new RegExp(`from app\\.models\\.${module} import\\s*[\\w(]`).test(envContent)) {
          // premature-ok: autogenerate 는 import 없는 모델을 보지 못한다 — 이 등록은 모델 자체의 속성이다.
          // 문구는 넣을 import 줄을 그대로 말한다 — 결과만 말하던 문구에 세션이 고칠 형태를 찾지 못했다.
          const classes = [...readFileSync(join(modelDir, file), "utf-8").matchAll(/^class (\w+)\(/gm)]
            .map((hit: RegExpMatchArray) => hit[1]);
          issues.push(
            `${module}: not imported in alembic/env.py — add ` +
              `\`from app.models.${module} import ${classes.length > 0 ? classes.join(", ") : "<ModelClass>"}  ` +
              "# noqa: F401 — on metadata` to backend/alembic/env.py beside the other model imports",
          );
        }
      }
    }

    // Main: 라우터 등록은 **라우터 파일이 생긴 뒤**에만 요구한다.
    // 모델만 만든 상태에서 "router not included" 를 띄우는 것은 첫 걸음에서 마지막 걸음을 요구하는 것이다.
    if (hasRouter && existsSync(mainPy)) {
      const mainContent = readFileSync(mainPy, "utf-8");
      const routerRegistration = new RegExp(`include_router\\(${name}\\.router(?:,|\\))`);
      if (!routerRegistration.test(mainContent)) {
        issues.push(`${name}: router not included in main.py`);
      }
    }

    // Dependencies: service DI must exist (SessionDep -> ServiceDep). A domain
    // whose service layer is a folder has one service per file, so it needs one
    // factory and one Annotated alias per file - not one named after the domain,
    // which no longer exists as a class once the service is split.
    //
    // Required **only where a router exists**, because an `Annotated[X,
    // Depends(...)]` alias has exactly one consumer: an endpoint signature.
    // Demanded of a router-less domain it produced guaranteed dead code -
    // measured: a lookup ledger and `batch_checkpoint` are reached only by a batch
    // job, which constructs `Service(session)` itself (rule://backend-batch),
    // and their two aliases sat unused while this rule insisted on them.
    const depsServicesPath = join(base, "dependencies", "services.py");
    if (existsSync(depsServicesPath)) {
      const depsContent = readFileSync(depsServicesPath, "utf-8");
      const serviceFiles = listDomainLayerFiles(serviceDir, name);
      const isFolder = serviceFiles.some((file) => file.includes(`${name}/`));
      const parts = isFolder
        ? serviceFiles.map((file) => {
            const leaf = (file.split("/").pop() ?? "").replace(/\.py$/, "");
            const leafCls = pascalCase(leaf);
            return { factory: `get_${name}_${leaf}_service`, cls: `${cls}${leafCls}Service` };
          })
        : [{ factory: `get_${name}_service`, cls: `${cls}Service` }];
      const routerContent = hasRouter ? readFileSync(routerPath, "utf-8") : "";
      for (const part of parts) {
        // Required of the services an endpoint injects, not of every service
        // that exists. An `Annotated[X, Depends(...)]` alias has exactly one
        // consumer — an endpoint signature — so demanding one for a service no
        // router mentions produces guaranteed dead code, and did: a lookup
        // ledger (no router at all) and `batch_checkpoint` (a leaf of a domain whose
        // router publishes the other three) each carried an alias nothing
        // injected, kept alive by this rule. `check-backend-contract` owns the
        // other direction, so the pair reads: declare exactly the aliases your
        // endpoints use.
        if (!routerContent.includes(part.cls)) continue;
        if (!depsContent.includes(part.factory)) {
          issues.push(`${name}: missing ${part.factory} in dependencies/services.py`);
        }
        if (!new RegExp(`${part.cls}Dep\\s*=\\s*Annotated\\[\\s*${part.cls}`).test(depsContent)) {
          issues.push(`${name}: missing ${part.cls}Dep Annotated DI in dependencies/services.py`);
        }
      }
    } else {
      // premature-ok: 프로젝트 기반 파일의 부재는 작업 순서가 아니라 설정 결함이다 — 어느 단계에서든 참이다.
      issues.push(`${name}: dependencies/services.py not found`);
    }
  }

  return issues;
}

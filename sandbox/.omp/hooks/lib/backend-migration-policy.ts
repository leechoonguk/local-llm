/**
 * Migration policy shared by the migration pre-hook and post-hook.
 *
 * Owns the three questions both hooks must answer identically:
 *   - is a revision already on the Git upstream (and therefore immutable)?
 *   - which tables does a revision touch (the one-table-per-revision rule)?
 *   - which integration migrations and seeded operation codes exist on disk
 *     (discovery is filesystem-driven — hardcoded revision lists are forbidden)?
 *
 * Keeping this in one module is what stops the pre-hook and post-hook from
 * disagreeing about whether an edit is allowed.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readdirSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join, relative } from "node:path";
// @ts-expect-error — Node builtin, not project-compiled
import { spawnSync } from "node:child_process";
import { resolveProjectRoot } from "./hook-project-root.ts";
import { listClosedVocabularies, parseClosedVocabularies } from "./backend-closed-vocab.ts";

const projectRoot = resolveProjectRoot();

/** Migrations live in one place; the git queries below are scoped to it. */
const MIGRATIONS_PATH = "backend/alembic/versions";

/** Upstream file sets per upstream commit — invalidated by a push, not by time. */
const upstreamCache = new Map<string, { pushed: Set<string>; modified: Set<string> }>();

/**
 * A revision whose unit is a mixin's column rather than a table's. It says so
 * by naming the mixin in its docstring and reading its tables from
 * `information_schema` - there is no table literal to count, and counting one
 * would be counting a copy.
 */
const MIXIN_MIGRATION = /AuditMixin[\s\S]*information_schema\.columns/;
const versionsDir = join(projectRoot, "backend", "alembic", "versions");

// Revisions 1–6 predate the enforced one-table/immutability policy. They are
// historical baseline and must not make every new check fail because of a
// pre-policy local correction. Every revision from 7 onward is enforced.
const FIRST_ENFORCED_MIGRATION_REVISION = 7;

export function isGrandfatheredMigration(filenameOrPath: string): boolean {
  const filename = filenameOrPath.split("/").pop() ?? "";
  const revision = Number(filename.split("_", 1)[0]);
  return Number.isInteger(revision) && revision < FIRST_ENFORCED_MIGRATION_REVISION;
}

export function isPushedMigration(relativePath: string): boolean {
  if (isGrandfatheredMigration(relativePath)) return false;
  const upstream = getUpstream();
  return upstream !== null && upstreamState(upstream).pushed.has(relativePath);
}

/**
 * The `op.` calls autogenerate writes from the models. A revision made of anything else - rows, a CHECK
 * body, an enum value - is one autogenerate has nothing to say about: it hands back an empty file to fill.
 */
const GENERATED_OPS = new Set([
  "create_table", "drop_table", "rename_table", "add_column", "drop_column", "alter_column",
  "create_index", "drop_index", "create_unique_constraint", "create_foreign_key",
]);

/**
 * Why a revision file written by hand cannot land, or null when it can.
 *
 * Two things made a hand-written revision wrong, and both are checkable at the
 * write: a number that is not the next one (measured: a local model guessed
 * occupied numbers and thrashed through ten filename variants), and a schema
 * change the models did not produce (autogenerate reads the models, so a typed
 * `create_table` is a second copy that can drift). A revision that continues
 * the chain and holds only what autogenerate cannot write is neither.
 * 측정(decks/harness-history): 수기 리비전을 전부 거절하던 동안 89셀 중 54셀에서 108회 거절이 났고, 105회는
 * 파일명 번호·revision·down_revision 이 사슬과 맞았다. 67회가 데이터 시드, 22회가 CHECK 제약 교체였다 — 둘 다
 * `migrate-gen` 이 빈 파일을 돌려주는 경우라, 통째로 생성한 파일을 버리고 같은 내용을 다시 썼다.
 * 사슬 가운데 빈 번호도 이을 자리다 — 측정(decks/harness-history): 생성된 리비전을 한 칸 뒤로 개명해 빈 번호가 생긴
 * 셀에서, 그 번호를 채우는 시드가 "끝 번호 다음" 만 받던 판정에 일곱 번 거절되고 33분 뒤 셸로 돌아 들어갔다.
 *
 * `claimed` is the ids this session was just allowed to write and that may not
 * be on disk yet: the hook runs for every call of a turn before the first one
 * executes, so a turn that writes 15, 16 and 17 is judged against a directory
 * that still ends at 14.
 */
export function handWrittenRevisionProblem(filename: string, body: string, claimed: readonly string[] = []): string | null {
  const generated = [...body.matchAll(/\bop\.([a-z_]+)\(/g)].map((m: string[]) => m[1]).find((name: string) => GENERATED_OPS.has(name));
  if (generated) {
    return (
      `a revision that creates or changes a table, column or index (\`op.${generated}\`) is generated from the models, ` +
      "not written - write the model and register it first, then run `make -C backend migrate-gen m=\"<message>\"` " +
      "and adjust the generated file if it needs it. " +
      "Only what autogenerate cannot write (a data seed, a CHECK constraint's body) may be written as a new file."
    );
  }
  const onDisk: string[] = existsSync(versionsDir)
    ? readdirSync(versionsDir).flatMap((name: string) => /^(\d+)_.*\.py$/.exec(name)?.slice(1, 2) ?? [])
    : [];
  const diskMax = Math.max(0, ...onDisk.map(Number));
  const known: string[] = [...onDisk, ...claimed.filter((id: string) => Number(id) > diskMax)];
  const last = known.reduce((a: string, b: string) => (Number(b) > Number(a) ? b : a), "0");
  const id = /^(\d+)_[^/]+\.py$/.exec(filename)?.[1];
  const taken = (n: number): string | undefined => known.find((k: string) => Number(k) === n);
  // A number is free when no file holds it - one already claimed may be written again (the first write may not
  // have landed), and so may a hole a rename left in the chain; the one before it must exist.
  const previous = id === undefined ? undefined : taken(Number(id) - 1);
  const free = id !== undefined && !onDisk.some((k: string) => Number(k) === Number(id));
  const numbered = free && (previous !== undefined || (Number(id) === 1 && known.length === 0));
  // The number to name is the first one the chain is missing: a hole before the end, else the one after it.
  let open = known.length === 0 ? 1 : Math.min(...known.map(Number));
  while (taken(open) !== undefined) open += 1;
  const next = String(open).padStart(last === "0" ? 1 : last.length, "0");
  const expect = numbered ? { id: id as string, down: previous } : { id: next, down: taken(open - 1) };
  const revision = /^revision\b[^=\n]*=\s*["']([^"']+)["']/m.exec(body)?.[1];
  const down = /^down_revision\b[^=\n]*=\s*(?:["']([^"']+)["']|None\b)/m.exec(body);
  const chained = down !== null && down[1] === expect.down;
  if (numbered && revision === expect.id && chained) return null;
  return (
    `a hand-written revision continues the chain: name the file \`${expect.id}_<what_it_does>.py\` with ` +
    `\`revision = "${expect.id}"\` and \`down_revision = ${expect.down === undefined ? "None" : `"${expect.down}"`}\` ` +
    `(this write: file \`${filename}\`, revision ${revision === undefined ? "missing" : `"${revision}"`}, ` +
    `down_revision ${down === null ? "missing" : down[1] === undefined ? "None" : `"${down[1]}"`}). ` +
    "Or run `make -C backend migrate-gen m=\"<message>\"`, which numbers an empty revision to fill."
  );
}

export function listIntegrationMigrationFiles(): string[] {
  if (!existsSync(versionsDir)) return [];
  return readdirSync(versionsDir)
    .filter((filename: string) => filename.endsWith(".py") && filename.includes("_integration_"))
    .sort();
}

/** The table whose rows are integration operations — the discovery filter. */
const OPERATION_TABLE = "integration_operation";

/** The live table that makes an operation executable: without a row here it 422s. */
const FIELD_TABLE = "integration_field";

/** The parent whose replacement cascades operations away. */
const PROVIDER_TABLE = "integration_provider";

/** A provider `_replace_` deletes its row first; operations cascade with it. */
const PROVIDER_DELETE = /\.delete\(\)|DELETE\s+FROM\s+integration_provider/i;

/** An operation row deleted by its own id - a `_replace_` on the way to re-seeding, or a retirement. */
const OPERATION_DELETE = /\.delete\(\)\.where\([^)]*\.id\s*==\s*OPERATION_ID\)/;

/** `provider.update()…values(code=…)` - a rename, which is how a code can arrive without an insert. */
const PROVIDER_CODE_UPDATE = /\.update\(\)[\s\S]{0,600}?values\([^)]*\bcode\s*=/;

/**
 * The canonical paging inputs an operation may declare, by family.
 *
 * Paging is a property of the endpoint, not of the client: some providers page,
 * some return everything. The canonical `key` is ours and standardised; the
 * `wire_path` stays whatever the provider calls it (`pageNo`/`numOfRows`,
 * `startIdx`/`endIdx`).
 *
 * A family is added by the first live operation that needs it — together with its
 * wire mapping and its `.http` proof — and never before: this file once carried a
 * `range_start`/`range_end` pair for exactly one operation that a provider replace
 * had already deleted, so the standard had no caller and no way to be wrong out loud.
 * RANGE stays with the transport's row-index windowing (`core/integration.py`,
 * `batch_step.range_start`): a provider that pages by row index has no page
 * number at all, and its operation declares this family instead of PAGE.
 *
 * Declaring half a family — or two families at once — is the failure this exists to
 * name: a window is a position and a size, from the same family.
 */
export const PAGING_FAMILIES: Readonly<Record<string, readonly string[]>> = {
  PAGE: ["page_no", "num_of_rows"],
  RANGE: ["range_start", "range_end"],
};

export const PAGING_KEYS: readonly string[] = Object.values(PAGING_FAMILIES).flat();

/** A `"code": "…"` literal in a seeded row. */
const CODE_LITERAL = /"code":\s*"([a-z0-9-]+)"/g;

/** `OPERATION_ID = uuid5(NAMESPACE_URL, "<seed>")` — the join key between seeds. */
const OPERATION_SEED = /OPERATION_ID\s*=\s*uuid5\([^,]+,\s*"([^"]+)"/;

/** `PROVIDER_ID = uuid5(NAMESPACE_URL, "<seed>")` — which provider a file configures. */
const PROVIDER_SEED = /PROVIDER_ID\s*=\s*uuid5\([^,]+,\s*"([^"]+)"/;

/**
 * `op.bulk_insert(` — the call site itself. The arguments are read by balancing
 * brackets, not by a regex.
 *
 * Measured: a regex requiring the row list to end on its own line matched only
 * multi-line literals, so the three newest operation seeds — every one written
 * since the format changed — were invisible, and discovery answered with a much
 * older revision's row. A reader that silently reads a three-revision-old seed is worse than one that refuses to
 * read at all.
 */
const BULK_INSERT_CALL = /op\.bulk_insert\(/g;

/**
 * `"response_root": "/body/items"` or `"response_root": PAGE_ROOT` in a seeded row.
 *
 * Seeds name the pointer through a module constant, so the identifier form is read
 * too — a check that only saw string literals would call every constant-using seed
 * rootless, which is the shape a paging operation is forbidden to have.
 */
const RESPONSE_ROOT = /"response_root":\s*(?:"([^"]*)"|([A-Z_][A-Z0-9_]*))/;

/** `"path_template": "/api/{key}/…"` or `"path_template": PATH_TEMPLATE` in a seeded row. */
const PATH_TEMPLATE = /"path_template":\s*(?:"([^"]*)"|([A-Z_][A-Z0-9_]*))/;

/** `"response_format": "CSV"` in a seeded row - a file door, read in chunks, never windowed. */
const RESPONSE_FORMAT = /"response_format":\s*(?:"([^"]*)"|([A-Z_][A-Z0-9_]*))/;

/** One `op.bulk_insert` call: the table argument and the rows argument, verbatim. */
interface BulkInsert {
  table: string;
  rows: string;
}

/**
 * Every `op.bulk_insert` call a migration performs **on the way up**.
 *
 * Nested brackets are why the arguments are split by balance and not by a regex: a
 * seeded `request_schema` carries JSON with its own `[` and `]`, and a lazy pattern
 * stops at the first of them.
 *
 * Calls written inside `def downgrade()` are skipped. Measured: a correcting revision restores
 * the previous revision's row on the way down, and reading that insert too made
 * discovery report the *old* `response_root` — `/body/items/0`, the index pin the
 * upgrade exists to remove. A reverse path is not a claim about the database's state.
 */
function bulkInserts(content: string): BulkInsert[] {
  const downgradeAt = content.search(/\ndef downgrade\(\)/);
  const calls: BulkInsert[] = [];
  for (const call of content.matchAll(BULK_INSERT_CALL)) {
    const callAt = call.index ?? 0;
    if (downgradeAt >= 0 && callAt > downgradeAt) continue;
    let depth = 1;
    let split = -1;
    let index = callAt + call[0].length;
    const start = index;
    for (; index < content.length && depth > 0; index += 1) {
      const character = content[index];
      if ("([{".includes(character)) depth += 1;
      else if (")]}".includes(character)) depth -= 1;
      else if (character === "," && depth === 1 && split < 0) split = index;
    }
    if (depth !== 0 || split < 0) continue;
    calls.push({
      table: content.slice(start, split).trim(),
      rows: content.slice(split + 1, index - 1).trim(),
    });
  }
  return calls;
}

/**
 * Columns a seed migration binds that the model does not have.
 *
 * A `table()` binding is a promise about the schema, and nothing static checked
 * it: measured, a local model wrote `display_name`, `description` and
 * `url_template` onto `integration_operation` - none of them exist - and the
 * mistake only surfaced as `sqlite3.OperationalError` inside a test. The model
 * file is the source of truth here, so the check reads both.
 */
export function listUnknownSeedColumns(): string[] {
  const modelPath = join(projectRoot, "backend", "app", "models", "integration.py");
  if (!existsSync(versionsDir) || !existsSync(modelPath)) return [];
  const model = readFileSync(modelPath, "utf-8");
  const known = new Map<string, Set<string>>();
  // `class IntegrationOperation(Base, AuditMixin):` … `__tablename__ = "integration_operation"`
  for (const block of model.split(/\nclass /).slice(1)) {
    const table = /__tablename__\s*=\s*"([a-z_]+)"/.exec(block)?.[1];
    if (table === undefined) continue;
    const columns = new Set<string>(["created_by", "updated_by", "created_at", "updated_at"]);
    for (const match of block.matchAll(/^\s{4}([a-z_][a-z0-9_]*)\s*:\s*Mapped\[/gm)) columns.add(match[1]);
    known.set(table, columns);
  }
  const issues: string[] = [];
  // Only the seeds a replay still runs. An early migration bound
  // `response_schema`, a column that existed then and was dropped later - judging
  // history against today's model reports four failures nobody can fix.
  // A provider replace cascades its operations away, so a seed older than its
  // owner's newest replace never runs again. Measured: a seed whose operation a
  // later replace removed binds `response_schema` - a column that existed then. The rule is the revision, not discoverability: a seed this
  // module cannot parse still runs at migration time, and its columns still have
  // to exist.
  // Suppression needs proof, and there are two kinds of file here. A seed whose
  // operation this module can read but whose row a later provider replace
  // cascaded away never runs again - it binds a column that existed then, and there is nothing to fix. A seed the module
  // *cannot* read is the opposite: it still runs, so its columns still have to
  // exist, and suppressing it is how a wrong column reaches the database.
  const live = new Set(listIntegrationOperations().map((operation) => operation.code));
  const unreadable = new Set(listUnreadableOperationSeeds().map((line) => line.split(":")[0]));
  for (const filename of liveSeedFiles()) {
    const content = readFileSync(join(versionsDir, filename), "utf-8");
    const named = [...content.matchAll(/"code":\s*"([a-z0-9-]+)"/g)].map((match) => match[1]);
    const dead = !unreadable.has(filename) && named.length > 0 && named.every((code) => !live.has(code));
    if (dead) continue;
    for (const binding of content.matchAll(/table\(\s*"([a-z_]+)"([\s\S]*?)\n\s*\)/g)) {
      const columns = known.get(binding[1]);
      if (columns === undefined) continue;
      for (const column of binding[2].matchAll(/column\(\s*"([a-z_]+)"/g)) {
        if (columns.has(column[1])) continue;
        issues.push(
          `${filename}: binds ${binding[1]}.${column[1]}, which the model does not declare - ` +
            `copy the column list from the model (${[...columns].sort().join(", ")})`,
        );
      }
    }
  }
  return issues;
}

/**
 * Pushed migrations a shell command would move, delete or rewrite.
 *
 * The write/edit guard only sees tool paths. Measured: a local model asked to
 * follow the new seed-naming rule renamed two **published** revisions with
 * `mv` - the one operation the rule exempts - and nothing stopped it, because a
 * rename is not a write. A published revision is immutable however the bytes
 * move, so the same policy has to read commands too.
 *
 * Read-only commands are not touched: naming a migration in `cat`, `grep` or
 * `git log` is how anyone learns what it did.
 */
export function listPushedMigrationsMutatedBy(command: string): string[] {
  // Verbs that relocate, delete or rewrite a file. `git mv`/`git rm` are the
  // same acts through another door, and a `>` redirect rewrites in place.
  // A shell is not the only door: an `eval` body moves the same bytes with
  // `fs.renameSync()` or `shutil.move()`, and those calls carry no shell verb at
  // all - a published revision renamed that way passed every check here, while a
  // sibling attempt was caught only because its comment happened to spell
  // `fs.rename `. The policy is about the file, so the language does not matter.
  const MUTATES =
    /\b(mv|rm|cp|rename|install|truncate|shred|sed\s+-i|tee|dd)\b|>\s*\S*backend\/alembic|git\s+(mv|rm)\b/;
  const MUTATES_IN_CODE =
    /\b(?:renameSync|unlinkSync|writeFileSync|rmSync|copyFileSync)\s*\(|\bshutil\.(?:move|copy\w*)\s*\(|\bos\.(?:rename|remove|replace|unlink)\s*\(/;
  if (!MUTATES.test(command) && !MUTATES_IN_CODE.test(command)) return [];
  const named = new Set<string>();
  for (const match of command.matchAll(/[\w./-]*alembic\/versions\/([\w.-]+\.py)/g)) named.add(match[1]);
  for (const match of command.matchAll(/(?:^|[\s"'(/])(\d+_[\w-]+\.py)\b/g)) named.add(match[1]);
  const pushed: string[] = [];
  for (const filename of named) {
    if (isPushedMigration(join("backend", "alembic", "versions", filename))) pushed.push(filename);
  }
  return pushed.sort();
}

/**
 * Seed files whose name does not say what they seed.
 *
 * `<rev>_(seed|replace)_<subject>_integration_<table>.py`, and the subject is the
 * row's own identity: the operation slug for `operation`/`field` seeds, the
 * provider slug for `provider`/`secret` seeds. Measured on this repository:
 * revisions 66, 70 and 72 seed three different operations under one name, so
 * neither a reader nor a filename-keyed tool can tell them apart - and the tool
 * silently kept only the newest.
 *
 * Published files are named here rather than renamed: a pushed migration is
 * immutable by policy, and the identity-keyed reader no longer depends on the
 * name being right.
 */
export function listMisnamedSeedFiles(): string[] {
  if (!existsSync(versionsDir)) return [];
  const issues: string[] = [];
  for (const filename of readdirSync(versionsDir).filter((f: string) => f.endsWith(".py")).sort()) {
    const parsed = /^\d+_(seed|replace)_(.+)_integration_([a-z_]+)\.py$/.exec(filename);
    if (parsed === null) continue;
    const [, kind, subject, table] = parsed;
    // A pushed migration is immutable by policy, so the rule can only bind files
    // that are still being written. The identity-keyed reader no longer depends
    // on the name being right, which is what makes grandfathering safe.
    if (isPushedMigration(join("backend", "alembic", "versions", filename))) continue;
    // 파일명이 지목한 테이블이 네 개 중 하나인지 먼저 본다. 예전에는 임의의 소문자 토큰을 받아서
    // `…_integration_fields.py`(복수형) 같은 오타가 조용히 통과했다 — 실측 감사에서 두 세션이
    // 같은 오타를 냈고 아무 지적도 없었다. 규약은 backend-migrations.md 에 이미 적혀 있다.
    // 문구는 바꿀 파일명을 말한다 — 결과만 말하던 문구에 세션이 고칠 형태를 찾지 못했다.
    const INTEGRATION_TABLES = new Set(["provider", "secret", "operation", "field"]);
    const content = readFileSync(join(versionsDir, filename), "utf-8");
    if (!namesIntegrationTable(content)) continue;
    if (!INTEGRATION_TABLES.has(table)) {
      const singular = table.replace(/s$/, "");
      const target = INTEGRATION_TABLES.has(singular) ? singular : "<provider|secret|operation|field>";
      issues.push(
        `${filename}: '_integration_${table}' is not one of the four integration tables ` +
          "(provider, secret, operation, field) — the filename must name the table it seeds; " +
          `rename it to ${filename.split("_")[0]}_${kind}_${subject}_integration_${target}.py ` +
          "(the singular name of the table whose rows it inserts)",
      );
      continue;
    }

    const operationSeed = OPERATION_SEED.exec(content)?.[1];
    const providerSeed = PROVIDER_SEED.exec(content)?.[1];
    const owns = table === "operation" || table === "field";
    const identity = owns ? operationSeed : providerSeed;
    if (identity === undefined) continue;
    const parts = identity.split("/");
    // `…/<provider>/<operation>` for an operation, `…/<provider>/provider` for the
    // provider itself: the row's own name is the last segment except there.
    const slug = owns ? (parts[parts.length - 1] ?? "") : (parts[parts.length - 2] ?? "");
    const wanted = slug.replace(/-/g, "_");
    const accepted = new Set([wanted, wanted.replace(/^search_/, "")]);
    if (accepted.has(subject)) continue;
    issues.push(
      `${filename}: names '${subject}', but it seeds '${slug}' - rename it to ` +
        `<revision>_${kind}_${[...accepted].sort((a, b) => a.length - b.length)[0]}_integration_${table}.py, ` +
        "because one file per identity is what makes a listing readable and a superseding revision unambiguous",
    );
  }
  return issues;
}

/**
 * The newest seed per **identity**, not per filename.
 *
 * Grouping by the filename's subject looked equivalent and was not: three
 * different operations of one provider were all called
 * `<rev>_seed_<provider>_integration_operation.py`, so a filename-keyed reader
 * treated the newest of the three as superseding the other two - and silently
 * stopped checking them. Identity is what the seed writes: the operation seed string for
 * operation/field rows, the provider seed string otherwise. Supersession is real
 * only between files that seed the *same* row.
 */
function liveSeedFiles(): string[] {
  const newest = new Map<string, { revision: number; filename: string }>();
  for (const filename of readdirSync(versionsDir).filter((f: string) => f.endsWith(".py"))) {
    const parsed = /^(\d+)_(?:seed|replace)_(.+)_integration_([a-z_]+)\.py$/.exec(filename);
    if (parsed === null) continue;
    const revision = Number.parseInt(parsed[1], 10);
    if (Number.isNaN(revision)) continue;
    const content = readFileSync(join(versionsDir, filename), "utf-8");
    const identity =
      OPERATION_SEED.exec(content)?.[1] ?? PROVIDER_SEED.exec(content)?.[1] ?? parsed[2];
    const key = identity + "/" + parsed[3];
    const previous = newest.get(key);
    if (previous === undefined || previous.revision < revision) newest.set(key, { revision, filename });
  }
  return [...newest.values()].sort((left, right) => left.revision - right.revision).map((entry) => entry.filename);
}

/** Raw SQL that writes the operation table — unreadable by design, so rejected. */
const RAW_OPERATION_INSERT = new RegExp(`INSERT\\s+INTO\\s+${OPERATION_TABLE}\\b`, "i");

export interface IntegrationOperation {
  code: string;
  /** The uuid5 seed string its id derives from, or null when the file omits it. */
  seed: string | null;
  /** A live `integration_field` seed shares this operation's seed string. */
  configured: boolean;
  /** The `response_root` its newest seed writes, or null when it maps one record. */
  root: string | null;
  /** The `path_template` its newest seed writes, or null when the file omits it. */
  pathTemplate: string | null;
  /**
   * The `response_format` its newest seed writes - `JSON` when the row omits
   * it, which is the column's server default. `CSV` is a file: one request, the
   * whole feed, read in chunks - so it has no paging keys and walks anyway.
   */
  format: string;
  /**
   * The code of the provider whose id the operation seed names, as a migrated
   * database carries it now - a rename (`provider.update().values(code=...)`)
   * is followed, so a provider renamed from `<old-code>` to `<new-code>` answers
   * `<new-code>` for its operations, not the old code their seed string says.
   * Null when the seed file carries no `PROVIDER_ID`.
   */
  provider: string | null;
}

/**
 * Table bindings a migration makes: `x = table("t")`, helpers that return one, and
 * `x = helper()`.
 *
 * `helpers` is returned because the table argument of an insert is written both ways —
 * `operation = _operation_table()` then `bulk_insert(operation, …)`, and
 * `bulk_insert(_operation_table(), …)` directly. Measured: knowing only the first
 * spelling made a seeded operation invisible, so nothing demanded its request file or
 * its contract test.
 */
function tableBindings(content: string): {
  bound: Map<string, string>;
  helpers: Map<string, string>;
  tables: Set<string>;
} {
  const bound = new Map<string, string>();
  const helpers = new Map<string, string>();
  // The body may not cross into the next function: an unbounded gap read the `table(`
  // of the *following* helper, so `_id` was recorded as the operation table and the
  // real helper was never bound. Measured — a seeded operation then had no resolvable
  // insert target at all.
  const helperReturn = /def\s+(\w+)\s*\([^)]*\)[^:]*:((?:(?!\ndef )[\s\S]){0,400}?)return\s+table\(\s*"([^"]+)"/g;
  for (const match of content.matchAll(helperReturn)) {
    helpers.set(match[1], match[3]);
  }
  for (const match of content.matchAll(/(\w+)\s*=\s*table\(\s*"([^"]+)"/g)) bound.set(match[1], match[2]);
  for (const match of content.matchAll(/(\w+)\s*=\s*(\w+)\(\)/g)) {
    const table = helpers.get(match[2]);
    if (table !== undefined) bound.set(match[1], table);
  }
  return { bound, helpers, tables: new Set([...bound.values(), ...helpers.values()]) };
}

/** The table an insert writes: an inline `table("t")`, a bound variable, or `helper()`. */
function insertTarget(insert: BulkInsert, bindings: ReturnType<typeof tableBindings>): string | undefined {
  if (insert.table.startsWith("table(")) return /table\(\s*"([^"]+)"/.exec(insert.table)?.[1];
  const call = /^(\w+)\(\s*\)$/.exec(insert.table);
  if (call !== null) return bindings.helpers.get(call[1]);
  return bindings.bound.get(insert.table);
}

/**
 * The `upgrade()` body of a migration — the only path a database actually took.
 *
 * A `downgrade` that deletes a row says nothing about what the migration did on the
 * way up. Measured: reading the whole file made the second provider's seed look like a
 * replace, which cascaded the first provider's operations out of discovery and left
 * the runner reporting a live operation as "no migration seeds it".
 */
function upgradeBody(content: string): string {
  const match = /\ndef upgrade\(\)[^:]*:\n([\s\S]*?)(?=\ndef |$)/.exec(content);
  return match?.[1] ?? "";
}

/** The reverse half, read for what a revision *stopped* writing. */
function downgradeBody(content: string): string {
  const match = /\ndef downgrade\(\)[^:]*:\n([\s\S]*?)(?=\ndef |$)/.exec(content);
  return match?.[1] ?? "";
}

/**
 * The body of every function the rows blob calls, and of the functions those call.
 *
 * One level was enough while every seed inlined its row dict. A `_previous_row()`
 * that returns `_row() | {…}` hides the `"code"` literal one call further down, and
 * a reader that stopped at the first level called that seed unreadable.
 */
function calledHelperBodies(content: string, rows: string, depth = 2): string {
  let text = "";
  for (const call of rows.matchAll(/(\w+)\s*\(/g)) {
    const body = new RegExp(`def\\s+${call[1]}\\s*\\([^)]*\\)[^:]*:([\\s\\S]*?)\\n(?=\\S|def )`).exec(content);
    if (body === null) continue;
    text += body[1];
    if (depth > 1) text += calledHelperBodies(content, body[1], depth - 1);
  }
  return text;
}

/**
 * Every operation the migrations put into `integration_operation`, with whether
 * a live `integration_field` seed makes it executable.
 *
 * Discovery is by **target table**, not by filename. The filename rule that
 * preceded it read only `_integration_operation` files and, once any `_replace_`
 * existed, dropped every `_seed_` one — measured consequence:
 * an operation seeded before the provider's replace was invisible, so the gates that
 * demand a request file and a contract-test anchor per integration both passed
 * while a live external API had neither.
 *
 * `configured` joins operation and field seeds through the `uuid5` seed string
 * they share, because the id itself is derived and cannot be compared as a
 * literal. An operation without a live field seed cannot resolve its path
 * template and answers 422 — that is a state to declare, not to declare in
 * production.
 *
 * A provider `_replace_` deletes its row and re-inserts it, and
 * `integration_operation.provider_id` is ON DELETE CASCADE — so every operation
 * seeded **before** that revision is gone unless a later revision seeds it
 * again. Measured: an operation seeded four revisions before its provider's
 * replace was erased by it and answers exactly like an operation that never
 * existed. Reporting it would demand a request file, a contract-test
 * anchor and a paging contract for a row no database has.
 *
 * An operation can also go on its own: a revision binding `integration_operation`
 * whose upgrade deletes by `OPERATION_ID` retires every seed of that operation
 * older than itself (an operation seeded early and retired by a revision dozens
 * later is gone from every migrated database). A `_replace_` deletes and re-inserts in one upgrade, so its own row is
 * seeded *at* the retiring revision, not before it, and survives - the same
 * `<` the provider cascade uses. Only the upgrade counts: the retiring
 * revision's downgrade re-seeds the row it took, which `bulkInserts` already
 * skips.
 */
export function listIntegrationOperations(): IntegrationOperation[] {
  if (!existsSync(versionsDir)) return [];
  const seedOf = new Map<string, string | null>();
  const seededAt = new Map<string, number>();
  const configuredSeeds = new Set<string>();
  const rootOf = new Map<string, string | null>();
  const templateOf = new Map<string, string | null>();
  const formatOf = new Map<string, string>();
  const providerOf = new Map<string, string>();
  const providerReplacedAt = new Map<string, number>();
  const operationRetiredAt = new Map<string, number>();
  const providerCodeOf = new Map<string, string>();
  for (const filename of readdirSync(versionsDir).filter((f: string) => f.endsWith(".py")).sort()) {
    const revision = Number.parseInt(filename.split("_")[0], 10);
    const content = readFileSync(join(versionsDir, filename), "utf-8");
    const bindings = tableBindings(content);
    const { tables } = bindings;
    const seed = OPERATION_SEED.exec(content)?.[1] ?? null;
    const providerSeed = PROVIDER_SEED.exec(content)?.[1] ?? null;
    if (tables.has(FIELD_TABLE) && seed !== null) configuredSeeds.add(seed);
    if (tables.has(PROVIDER_TABLE) && providerSeed !== null && PROVIDER_DELETE.test(upgradeBody(content))) {
      providerReplacedAt.set(providerSeed, Math.max(providerReplacedAt.get(providerSeed) ?? 0, revision));
    }
    if (tables.has(OPERATION_TABLE) && seed !== null && OPERATION_DELETE.test(upgradeBody(content))) {
      operationRetiredAt.set(seed, Math.max(operationRetiredAt.get(seed) ?? 0, revision));
    }
    if (tables.has(PROVIDER_TABLE) && providerSeed !== null) {
      // The provider's current code: the newest insert or rename of its seed
      // wins, in revision order (the same reading `listIntegrationProviderCodes`
      // makes, kept per seed so an operation can be joined to it).
      for (const insert of bulkInserts(content)) {
        if (insertTarget(insert, bindings) !== PROVIDER_TABLE) continue;
        const scope = `${insert.rows}${calledHelperBodies(content, insert.rows)}`;
        for (const code of scope.matchAll(CODE_LITERAL)) providerCodeOf.set(providerSeed, code[1]);
      }
      const upgrade = upgradeBody(content);
      if (PROVIDER_CODE_UPDATE.test(`${upgrade}${calledHelperBodies(content, upgrade)}`)) {
        for (const code of resolvedCodes(content, upgrade)) providerCodeOf.set(providerSeed, code);
      }
    }
    if (!tables.has(OPERATION_TABLE)) continue;
    for (const insert of bulkInserts(content)) {
      if (insertTarget(insert, bindings) !== OPERATION_TABLE) continue;
      const scope = `${insert.rows}${calledHelperBodies(content, insert.rows)}`;
      const root = seededRoot(content, scope);
      const template = seededPathTemplate(content, scope);
      const format = seededLiteral(content, scope, RESPONSE_FORMAT) ?? "JSON";
      for (const code of scope.matchAll(CODE_LITERAL)) {
        seedOf.set(code[1], seed);
        seededAt.set(code[1], revision);
        rootOf.set(code[1], root);
        templateOf.set(code[1], template);
        formatOf.set(code[1], format);
        if (providerSeed !== null) providerOf.set(code[1], providerSeed);
      }
    }
  }
  for (const [code, revision] of seededAt) {
    const replaced = providerReplacedAt.get(providerOf.get(code) ?? "") ?? 0;
    const retired = operationRetiredAt.get(seedOf.get(code) ?? "") ?? 0;
    if (revision < Math.max(replaced, retired)) seedOf.delete(code);
  }
  return [...seedOf.entries()]
    .map(([code, seed]) => ({
      code,
      seed,
      configured: seed !== null && configuredSeeds.has(seed),
      root: rootOf.get(code) ?? null,
      pathTemplate: templateOf.get(code) ?? null,
      format: formatOf.get(code) ?? "JSON",
      provider: providerCodeOf.get(providerOf.get(code) ?? "") ?? null,
    }))
    .sort((left, right) => left.code.localeCompare(right.code));
}

/**
 * The provider codes a migrated database actually carries.
 *
 * A sync job names its provider and its operation by code, and both are
 * resolved at 03:00 against rows a revision inserted - so the pair is a
 * reference the type system cannot see. Read from the inserts rather than from
 * the running database, because a check that needed Postgres would pass on the
 * machine that already had the row and fail on a fresh clone.
 */
export function listIntegrationProviderCodes(): string[] {
  if (!existsSync(versionsDir)) return [];
  const codes = new Set<string>();
  for (const filename of readdirSync(versionsDir).filter((f: string) => f.endsWith(".py")).sort()) {
    const content = readFileSync(join(versionsDir, filename), "utf-8");
    const bindings = tableBindings(content);
    if (!bindings.tables.has(PROVIDER_TABLE)) continue;
    for (const insert of bulkInserts(content)) {
      if (insertTarget(insert, bindings) !== PROVIDER_TABLE) continue;
      const scope = `${insert.rows}${calledHelperBodies(content, insert.rows)}`;
      for (const code of scope.matchAll(CODE_LITERAL)) codes.add(code[1]);
    }
    // A code also arrives by rename, and only the upgrade's value survives: a
    // revision renames `<old-code>` to `<new-code>` through
    // `provider.update().values(code=CODE)`, with the old code named by the
    // downgrade. Reading inserts alone called the new code unseeded while every
    // migrated database carried it - measured, on the renamed provider's first gate.
    const upgrade = upgradeBody(content);
    const renames = `${upgrade}${calledHelperBodies(content, upgrade)}`;
    if (!PROVIDER_CODE_UPDATE.test(renames)) continue;
    const previous = new Set(resolvedCodes(content, downgradeBody(content)));
    for (const code of resolvedCodes(content, upgrade)) {
      codes.add(code);
      previous.delete(code);
    }
    // The code the downgrade restores is the one this revision replaced: it is
    // no longer in any migrated database, and leaving it listed would accept a
    // job naming a provider that stopped existing.
    for (const stale of previous) codes.delete(stale);
  }
  return [...codes].sort();
}

/**
 * Code-shaped strings a body names, following one constant indirection.
 *
 * `_set_identity(CODE, DISPLAY_NAME)` carries its value in a module constant, so
 * the literal is not at the call site. `DISPLAY_NAME` resolves to `공공데이터포털`,
 * which is not code-shaped and is dropped - the shape is what separates the two.
 */
function resolvedCodes(content: string, body: string): string[] {
  const codes: string[] = [];
  for (const literal of body.matchAll(/"([a-z0-9-]+)"/g)) codes.push(literal[1]);
  for (const name of body.matchAll(/\b([A-Z][A-Z0-9_]{2,})\b/g)) {
    const value = new RegExp(`^${name[1]}\\s*(?::\\s*str)?\\s*=\\s*"([^"]*)"`, "m").exec(content);
    if (value !== null && /^[a-z0-9-]+$/.test(value[1])) codes.push(value[1]);
  }
  return codes;
}

/**
 * The leading string elements of every tuple a seed module writes.
 *
 * A field seed lists its rows as positional tuples, and four readers each
 * spelled their own `\(\s*'([a-z0-9_]+)'\s*,\s*'…'` — single quotes and a
 * lower-case key. A seed written with double quotes, or keyed by the wire name
 * in upper case, read as empty, and the checks reported what was not there.
 * 측정(decks/harness-history): r135 ledger 의 시드가 `("PKLT_CD", "/PKLT_CD", …)` 였다 — "seeds no paging
 * keys"(행은 있었다)와 "answers no RESPONSE rows"(여덟 행이 있었다)가 났고, 세션은 검사 정규식을 node -e 로
 * 재현하는 데 2.5분을 쓴 뒤 키를 소문자로만 바꿔, 맞게 써 둔 열 이름을 와이어 약어로 돌렸다(81.6분, 9/14).
 * 같은 "no RESPONSE rows" 를 본 40 세션 가운데 17 이 대문자 키, 5 가 큰따옴표였다.
 *
 * Comments and string contents are skipped, so a bracket inside a description
 * (`'자연키 (String(14))'`) opens no row. A row ends at its first element that
 * is not a string literal; fewer than two strings is not a seed row.
 */
export function seedTuples(source: string): string[][] {
  const literal = /'''[\s\S]*?'''|"""[\s\S]*?"""|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/y;
  const element = /\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)")\s*(?=[,)])/y;
  const rows: string[][] = [];
  for (let at = 0; at < source.length; at += 1) {
    const character = source[at];
    if (character === "#") {
      const end = source.indexOf("\n", at);
      if (end < 0) break;
      at = end;
    } else if (character === "'" || character === '"') {
      literal.lastIndex = at;
      if (literal.exec(source) !== null) at = literal.lastIndex - 1;
    } else if (character === "(") {
      const row: string[] = [];
      for (let next = at + 1; ; next = element.lastIndex + 1) {
        element.lastIndex = next;
        const read = element.exec(source);
        if (read === null) break;
        row.push(read[1] ?? read[2]);
        if (source[element.lastIndex] !== ",") break;
      }
      if (row.length >= 2) rows.push(row);
    }
  }
  return rows;
}

/**
 * One value per operation seed, read from the newest revision that seeds its fields.
 *
 * Only the newest counts: a `_replace_` deletes the operation's rows before
 * inserting its own, so unioning every revision resurrects keys that no longer
 * exist — renaming `maker_nm` to `maker_name` demanded a 200 block for both, one
 * of which the API would reject. `read` returning `undefined` passes a revision over.
 */
function newestFieldSeeds<T>(read: (content: string, filename: string) => T | undefined): Map<string, T> {
  const bySeed = new Map<string, { revision: number; value: T }>();
  if (!existsSync(versionsDir)) return new Map();
  for (const filename of readdirSync(versionsDir).filter((f: string) => f.endsWith(".py")).sort()) {
    const content = readFileSync(join(versionsDir, filename), "utf-8");
    const { tables } = tableBindings(content);
    const seed = OPERATION_SEED.exec(content)?.[1] ?? null;
    if (!tables.has(FIELD_TABLE) || seed === null) continue;
    const revision = Number.parseInt(filename.split("_")[0], 10);
    if (Number.isNaN(revision)) continue;
    const previous = bySeed.get(seed);
    if (previous !== undefined && previous.revision > revision) continue;
    const value = read(content, filename);
    if (value !== undefined) bySeed.set(seed, { revision, value });
  }
  return new Map([...bySeed].map(([seed, { value }]) => [seed, value]));
}

/** The same, keyed by operation code. */
function perOperation<T>(bySeed: Map<string, T>): Map<string, T> {
  const byCode = new Map<string, T>();
  for (const operation of listIntegrationOperations()) {
    if (operation.seed === null) continue;
    const seeded = bySeed.get(operation.seed);
    if (seeded !== undefined) byCode.set(operation.code, seeded);
  }
  return byCode;
}

/** A REQUEST row the caller supplies — with or without a location column between the wire name and the source. */
function fromCaller(row: string[]): boolean {
  return row[2] === "CALLER" || (/^[A-Z_]+$/.test(row[2] ?? "") && row[3] === "CALLER");
}

/** The tuples of a seed's module-level `RESPONSE_ROWS = [` list, or `undefined` when it declares none. */
function responseRows(content: string): string[][] | undefined {
  const block = /^RESPONSE_ROWS\s*=\s*\[([\s\S]*?)^\]/m.exec(content)?.[1];
  return block === undefined ? undefined : seedTuples(block);
}

/**
 * Record keys per operation code - the RESPONSE rows relative to one element of
 * the response root, from the newest field seed. Envelope rows (`result_code`,
 * `total_count`) live in a separate `ENVELOPE_ROWS` list and are not records.
 *
 * A ledger fed by an operation stores these keys, and this is the list a ledger's
 * `from_record` is checked against in both directions: a key it reads that the
 * seed never answers is a column that stays NULL forever, and a key the seed
 * answers that it neither reads nor declines is data dropped on the floor.
 */
export function listIntegrationResponseKeys(): Map<string, string[]> {
  // The second element is the wire path whatever the locator: a JSON pointer
  // (`'/item/prdlstNm'`) or an HTML selector (`'td:nth-child(3)'`, `'a@href'`).
  // Reading pointers only made the first screen feed's key list empty, and an
  // empty list passed the from_record diff by having nothing to diff.
  return perOperation(newestFieldSeeds((content) => responseRows(content)?.map((row) => row[0])));
}

export function listIntegrationOperationCodes(): string[] {
  return listIntegrationOperations().map((operation) => operation.code);
}

/** The `response_root` a seeded row writes, following one constant indirection. */
function seededRoot(content: string, scope: string): string | null {
  return seededLiteral(content, scope, RESPONSE_ROOT);
}

/** The `path_template` a seeded row writes, following one constant indirection. */
function seededPathTemplate(content: string, scope: string): string | null {
  return seededLiteral(content, scope, PATH_TEMPLATE);
}

function seededLiteral(content: string, scope: string, pattern: RegExp): string | null {
  const match = pattern.exec(scope);
  if (match === null) return null;
  if (match[1] !== undefined) return match[1];
  const literal = new RegExp(`^${match[2]}\\s*=\\s*"([^"]*)"`, "m").exec(content);
  return literal?.[1] ?? null;
}

/**
 * Caller-supplied REQUEST field keys per operation code.
 *
 * A seeded input nobody ever sends is an untested parameter: the request file
 * used to exercise one of an operation's seven CALLER fields, so six wire
 * mappings had never been called once.
 *
 * Both shapes the field seeds use are read: a positional tuple list — with or without
 * a location column between the wire name and the source
 * (`('title', 'titleNm', 'CALLER', …)`, `('range_start', 'range_start', 'PATH',
 * 'CALLER', …)`) — and explicit dicts with `"key"` and `"value_source"`. SECRET and
 * LITERAL fields are excluded: the caller does not supply them. Measured: a reader
 * that assumed the source was always the third element saw none of a located
 * operation's inputs, so its paging keys read as "the operation seeds none".
 */
export function listIntegrationCallerInputs(): Map<string, string[]> {
  return perOperation(
    newestFieldSeeds((content) => {
      const keys = new Set<string>();
      for (const row of seedTuples(content)) {
        if (fromCaller(row)) keys.add(row[0]);
      }
      for (const entry of content.matchAll(/"key":\s*"([a-z0-9_]+)"[\s\S]{0,240}?"value_source":\s*"CALLER"/g)) {
        keys.add(entry[1]);
      }
      return [...keys].sort();
    }),
  );
}

/**
 * PATH-located REQUEST wire names per operation code, from the newest field seed.
 *
 * A `path_template` placeholder with no field to fill it is unresolvable at call time
 * (`Request path variables are unresolved`), and nothing static caught it: measured on a
 * seed whose template ended in `/{filters}` while the filters were PATH_QUERY rows that
 * append their own segment.
 */
export function listIntegrationPathFields(): Map<string, string[]> {
  return perOperation(
    newestFieldSeeds((content) => {
      const wires = new Set<string>();
      for (const row of seedTuples(content)) {
        if (row[2] === "PATH" && row[1] !== "") wires.add(row[1]);
      }
      for (const entry of content.matchAll(/"wire_path":\s*"([^"]+)"[\s\S]{0,240}?"location":\s*"PATH"/g)) {
        wires.add(entry[1]);
      }
      for (const entry of content.matchAll(/"location":\s*"PATH"[\s\S]{0,240}?"wire_path":\s*"([^"]+)"/g)) {
        wires.add(entry[1]);
      }
      return [...wires].sort();
    }),
  );
}

/**
 * Seed keys that are nothing but the provider's wire name.
 *
 * `skill://integration` takes the key from the column's documented description, not
 * from the wire name: the key is the contract our side reads — a caller's filter, a
 * record's key, a ledger column — and a key that is just the provider's spelling
 * publishes that spelling to everything that reads it, so swapping provider breaks
 * them. A measured run keyed all four of an operation's filters that way and passed
 * every hook and all 150 tests (measured) — the convention was stated in three
 * places and enforced in none.
 *
 * Two kinds of row are judged, and a provider wire name is upper-case in both:
 * - CALLER inputs, wherever the row locates them — 측정: 정답 ledger 7셀 중 5셀이 필터를 `('PKLT_KND', 'PKLT_KND',
 *   'PATH', …)` 로 심었다; 위치를 고친 뒤에야 키를 짚으면 같은 행을 두 번 고친다. A path parameter never
 *   matches: its `wire_path` is already the caller's word (`service_key`, `range_start`), lower-case.
 * - RESPONSE rows whose pointer ends in an underscore-joined abbreviation
 *   (`/PKLT_CD`). A single word the description itself uses (`isbn` for `/ISBN`)
 *   is not the provider's spelling. 측정(decks/harness-history): r135 ledger 가 응답 키를
 *   `pklt_cd`·`tot_pklt_cnt` 로 지어 모델 열·스키마·테스트까지 그 이름으로 맞췄다 — 시드·from_record·열이
 *   서로 맞아 게이트는 초록이었고 정식 키로 레코드를 만드는 테스트 다섯이 깨졌다.
 *
 * The key is compared without case, so the wire name written as it is (`'PKLT_KND'`)
 * is judged like its lower-cased form. Verified against every field seed in the
 * tree: no false positive.
 *
 * Newest seed per owner, like every other reader in this module — a `_replace_`
 * supersedes the keys it replaced.
 */
export function wireNamedKeys(content: string): string[] {
  const bad: string[] = [];
  for (const row of seedTuples(content)) {
    if (fromCaller(row) && /^[A-Z][A-Z0-9_]*$/.test(row[1]) && row[0].toLowerCase() === row[1].toLowerCase()) {
      bad.push(`${row[0]} (wire ${row[1]})`);
    }
  }
  for (const row of responseRows(content) ?? []) {
    const wire = row[1].split("/").pop() ?? "";
    if (/^[A-Z0-9]+(?:_[A-Z0-9]+)+$/.test(wire) && row[0].toLowerCase() === wire.toLowerCase()) {
      bad.push(`${row[0]} (wire ${row[1]})`);
    }
  }
  const dict =
    /"key":\s*"([a-z0-9_]+)"[\s\S]{0,240}?"wire_path":\s*"([A-Z0-9_]+)"[\s\S]{0,240}?"location":\s*"(?:PATH_QUERY|QUERY)"/g;
  for (const match of content.matchAll(dict)) {
    if (match[1] === match[2].toLowerCase()) bad.push(`${match[1]} (wire ${match[2]})`);
  }
  return bad;
}

/** The same judgement over every operation's newest field seed, as check issues. */
export function listWireNamedSeedKeys(): string[] {
  const named = newestFieldSeeds((content, filename) => ({ filename, bad: wireNamedKeys(content) }));
  const issues: string[] = [];
  for (const { filename, bad } of named.values()) {
    if (bad.length === 0) continue;
    issues.push(
      `alembic/versions/${filename}: field key(s) are the provider's wire name — ` +
        `${bad.join(", ")}. The key is our side's name for the field — what a caller passes, what the record ` +
        "carries and what a ledger column is called — and comes from the field's documented description " +
        "(the requirement's own name for it where it gives one); the wire name stays in the row's second " +
        "element. A wire-named key publishes the provider's spelling to everything that reads it",
    );
  }
  return issues;
}

/**
 * Migrations that write the operation table in a shape this module cannot read.
 *
 * A silent miss is the failure mode being closed here: an unreadable seed used
 * to mean "no operation exists", so no request file and no contract test were
 * required. Three shapes are therefore reported instead of ignored: raw SQL, an
 * insert whose rows carry no `"code"` literal, and an insert whose rows are handed
 * over as a variable — measured, a refactor to `op.bulk_insert(operation, rows)`
 * made the newest operation seed invisible to every reader here while the database
 * kept serving it.
 */
export function listUnreadableOperationSeeds(): string[] {
  if (!existsSync(versionsDir)) return [];
  const unreadable: string[] = [];
  for (const filename of readdirSync(versionsDir).filter((f: string) => f.endsWith(".py")).sort()) {
    const content = readFileSync(join(versionsDir, filename), "utf-8");
    if (RAW_OPERATION_INSERT.test(content)) {
      unreadable.push(`${filename}: writes ${OPERATION_TABLE} through raw SQL`);
      continue;
    }
    const bindings = tableBindings(content);
    if (!bindings.tables.has(OPERATION_TABLE)) continue;
    for (const insert of bulkInserts(content)) {
      const target = insertTarget(insert, bindings);
      if (target === undefined) {
        unreadable.push(
          `${filename}: bulk_insert names its table as \`${insert.table}\`, which this module ` +
            "cannot resolve — bind it to a variable or call the table helper directly",
        );
        continue;
      }
      if (target !== OPERATION_TABLE) continue;
      if (!insert.rows.startsWith("[")) {
        unreadable.push(
          `${filename}: bulk_insert into ${OPERATION_TABLE} passes rows as \`${insert.rows}\` — ` +
            "the rows must be a literal list so the seed can be read without running it",
        );
        continue;
      }
      const scope = `${insert.rows}${calledHelperBodies(content, insert.rows)}`;
      if (!new RegExp(CODE_LITERAL.source).test(scope)) {
        unreadable.push(`${filename}: bulk_insert into ${OPERATION_TABLE} carries no "code" literal`);
      }
    }
  }
  return unreadable;
}

/**
 * Two providers on one host — a portal duplicated per dataset.
 *
 * A provider **is** a portal: one `base_url` and one credential, with an
 * operation per dataset under it. A seeded row once
 * said `<포털> <데이터셋명>` / `<portal>-<dataset>` instead, which names a dataset
 * in the provider — and a dataset in the provider leaves the portal's *second*
 * dataset nowhere to go but a second provider row holding a second copy of the
 * same `service-key`. `library-union-portal` shows the shape that works: three
 * operations (title, holding, loan stat) under one provider and one key.
 *
 * Checked by host, not by name, because the name is exactly what drifted. The
 * newest revision per provider seed wins, so a `_correct_` that moves a host and
 * a `_replace_` that reseeds one are both read as today's value.
 */
export function listProvidersSharingAHost(): string[] {
  if (!existsSync(versionsDir)) return [];
  const BASE_URL = /"base_url":\s*"([^"]+)"|BASE_URL\s*=\s*"([^"]+)"/;
  const newest = new Map<string, { revision: number; host: string }>();
  for (const filename of readdirSync(versionsDir).filter((f: string) => f.endsWith(".py")).sort()) {
    const content = readFileSync(join(versionsDir, filename), "utf-8");
    if (!tableBindings(content).tables.has(PROVIDER_TABLE)) continue;
    const seed = PROVIDER_SEED.exec(content)?.[1];
    const url = BASE_URL.exec(content);
    const revision = Number.parseInt(filename.split("_")[0], 10);
    if (seed === undefined || url === null || Number.isNaN(revision)) continue;
    // 전역 `URL` 은 dom lib 에서만 온다(하네스 tsconfig 는 ES2024 전용) — authority 를 정규식으로 뽑는다.
    const authority = /^[a-z][\w+.-]*:\/\/(?:[^/?#@]*@)?([^/?#]+)/i.exec(url[1] ?? url[2]);
    if (authority === null) continue;
    const host = authority[1].toLowerCase();
    if ((newest.get(seed)?.revision ?? -1) < revision) newest.set(seed, { revision, host });
  }
  const seedsByHost = new Map<string, string[]>();
  for (const [seed, { host }] of newest) {
    seedsByHost.set(host, [...(seedsByHost.get(host) ?? []), seed]);
  }
  const issues: string[] = [];
  for (const [host, seeds] of seedsByHost) {
    if (seeds.length < 2) continue;
    issues.push(
      `${host}: ${seeds.length} providers seed the same host (${seeds.sort().join(", ")}) — ` +
        "a provider is a portal, so a second dataset on it is another operation under the " +
        "existing row, not a second provider carrying a second copy of the same credential",
    );
  }
  return issues;
}

const TABLE_PATTERNS = [
  /op\.(?:create_table|drop_table|add_column|drop_column|alter_column|batch_alter_table)\(\s*["']([^"']+)["']/g,
  /op\.create_index\(\s*[^,]+,\s*["']([^"']+)["']/g,
  /op\.drop_index\([^)]*table_name\s*=\s*["']([^"']+)["']/g,
  /op\.(?:create|drop)_(?:primary_key|unique_constraint|check_constraint|foreign_key|constraint)\(\s*[^,]+,\s*["']([^"']+)["']/g,
  /\b(?:ALTER|CREATE|DROP)\s+TABLE\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?["']?([a-zA-Z_][a-zA-Z0-9_]*)/gi,
  /\btable\(\s*["']([^"']+)["']/g,
];

/**
 * A rename is one table wearing two names, so it counts once — under the name
 * the revision leaves behind. Nothing in TABLE_PATTERNS matched
 * `op.rename_table`, so a rename revision read as touching **no** table and
 * failed the one-table rule for having done nothing.
 */
const RENAME_PATTERN = /op\.rename_table\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']/g;

/**
 * What a rename must carry with it, because PostgreSQL does not.
 *
 * `ALTER TABLE ... RENAME` moves the table and leaves every index, constraint
 * and the primary key under the *old* table's name. `alembic check` compares
 * indexes by name and so catches those, but it does not compare primary key
 * names at all - measured here: eleven renamed ledgers kept `<old>_pkey`, the
 * gate stayed green, and the next table to take one of those names was created
 * as `<old>_pkey1`. A constraint name that
 * says the wrong table is a lie a reader has no way to catch, so the rename
 * revision has to say the pkey too (`rule://backend-table-design`).
 */
const PKEY_DROP = /op\.drop_constraint\(\s*["']([^"']+)_pkey["']/g;
const PKEY_CREATE = /op\.create_primary_key\(\s*["']([^"']+)_pkey["']/g;

/** A rename revision names its primary key on both sides, or it renamed half a table. */
function checkRenameCarriesItsPrimaryKey(filename: string, content: string): string[] {
  const upgrade = content.split("def downgrade")[0];
  const issues: string[] = [];
  for (const match of upgrade.matchAll(RENAME_PATTERN)) {
    const [, from, to] = match;
    const dropped = [...upgrade.matchAll(PKEY_DROP)].map((hit: RegExpMatchArray) => hit[1]);
    const created = [...upgrade.matchAll(PKEY_CREATE)].map((hit: RegExpMatchArray) => hit[1]);
    if (!dropped.includes(from) || !created.includes(to)) {
      issues.push(
        `${filename}: renames ${from} to ${to} without renaming its primary key — ` +
          `PostgreSQL leaves it as ${from}_pkey and alembic never compares it; add ` +
          `op.drop_constraint("${from}_pkey", "${to}", type_="primary") and ` +
          `op.create_primary_key("${to}_pkey", "${to}", ["id"])`,
      );
    }
  }
  return issues;
}

/**
 * `op.execute` with a SQL string, which is what the ban is about.
 *
 * A string (or `sa.text(...)`) hides its target from every reader here; a
 * SQLAlchemy statement names a table object this file declared.
 */
const RAW_EXECUTE_PATTERN = /op\.execute\(\s*(?:f?["']|(?:sa\.)?text\()/;

/**
 * A revision that creates a schema a library owns the tables of - the agent's
 * checkpointer threads (`agent_checkpoint`): the library's `setup()` creates
 * and migrates its own tables, and a schema autogenerate does not read is what
 * keeps them from being proposed for a drop. Such a revision names a schema,
 * through SQLAlchemy's own construct, and no table.
 */
const SCHEMA_MIGRATION = /op\.execute\(\s*sa\.schema\.CreateSchema\(/;

/** The metadata block alembic generates, in the order it generates it. */
const METADATA_FIELDS = ["revision", "down_revision", "branch_labels", "depends_on"];

/**
 * Layout of one revision file. A migration is read years later, by someone
 * deciding whether it can be reverted — so the shape has to be uniform and the
 * reverse path has to state its own terms.
 */
function checkMigrationLayout(filename: string, content: string): string[] {
  const issues: string[] = [];

  // A revision's filename slug is its history entry. Measured (optimal-set
  // cell #1): `make migrate-gen m=""` produced `75_.py` — an empty slug the
  // gate accepted.
  if (!/^\d+_[a-z0-9](?:[a-z0-9_]*[a-z0-9])?\.py$/.test(filename)) {
    issues.push(
      `${filename}: filename needs a non-empty snake_case slug — \`NN_<what_it_does>.py\` ` +
        '(run `make migrate-gen m="<message>"` with a real message)',
    );
  }

  const docstring = /^"""([^\n]*)\n([\s\S]*?)"""/.exec(content);
  if (docstring === null) {
    issues.push(`${filename}: missing module docstring — the summary and Revision ID header`);
  } else {
    if (docstring[1].trim() === "") {
      issues.push(`${filename}: docstring summary line is empty — name the change`);
    }
    if (!/Revision ID:\s*\S/.test(docstring[2]) || !/Revises:/.test(docstring[2])) {
      issues.push(`${filename}: docstring must keep the "Revision ID:" / "Revises:" header`);
    }
  }

  const declared = /^revision:\s*str\s*=\s*["']([^"']+)["']/m.exec(content);
  const fromName = filename.split("_", 1)[0];
  if (declared === null) {
    issues.push(`${filename}: no \`revision: str = ...\` declaration`);
  } else if (declared[1] !== fromName) {
    issues.push(
      `${filename}: filename revision "${fromName}" != declared revision "${declared[1]}"` +
        " — `alembic downgrade <rev>` takes the declared one, so they must agree",
    );
  }

  const order = METADATA_FIELDS.map((field) => content.indexOf(`\n${field}:`)).filter((i) => i >= 0);
  if (order.length !== METADATA_FIELDS.length) {
    issues.push(`${filename}: metadata block must declare ${METADATA_FIELDS.join(", ")}`);
  } else if (order.some((position, index) => index > 0 && position < order[index - 1])) {
    issues.push(`${filename}: metadata block out of order — ${METADATA_FIELDS.join(" -> ")}`);
  }

  const upgrade = /\ndef upgrade\(\) -> None:\n([\s\S]*?)(?=\ndef |$)/.exec(content);
  const downgrade = /\ndef downgrade\(\) -> None:\n([\s\S]*?)(?=\ndef |$)/.exec(content);
  if (upgrade === null) issues.push(`${filename}: no \`upgrade()\``);
  if (downgrade === null) {
    issues.push(`${filename}: no \`downgrade()\` — every revision declares its reverse`);
  } else {
    const body = downgrade[1]
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"));
    const inert = body.length === 0 || body.every((line) => line === "pass" || /^"""/.test(line));
    if (inert) {
      issues.push(
        `${filename}: \`downgrade()\` is a silent no-op — reverse the change, or ` +
          "`raise NotImplementedError(<reason>)` so a downgrade fails instead of lying",
      );
    }
  }
  if (upgrade !== null) {
    const upgradeBody = upgrade[1]
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"));
    const upgradeInert = upgradeBody.length === 0 || upgradeBody.every((line) => line === "pass" || /^"""/.test(line));
    if (upgradeInert) {
      issues.push(
        `${filename}: \`upgrade()\` is a no-op — an empty autogenerate means the schema ` +
          "already matches; delete the revision instead of keeping an empty history entry",
      );
    }
  }

  if (!content.endsWith("\n")) {
    issues.push(`${filename}: no final newline — the last line is not a line`);
  } else if (content.endsWith("\n\n")) {
    issues.push(`${filename}: blank line at end of file — keep exactly one final newline`);
  }

  const firstFunction = content.search(/^def /m);
  for (const match of content.matchAll(/^([A-Za-z_][A-Za-z0-9_]*)(?::[^=\n]+)?\s*=/gm)) {
    const [, name] = match;
    if (METADATA_FIELDS.includes(name)) continue;
    if (name !== name.toUpperCase()) {
      issues.push(`${filename}: module constant \`${name}\` must be UPPER_SNAKE_CASE`);
    }
    if (firstFunction >= 0 && (match.index ?? 0) > firstFunction) {
      issues.push(`${filename}: module constant \`${name}\` declared after the first function`);
    }
  }

  return issues;
}

/**
 * Schema is declared on the model and applied by a migration - never by hand
 * and never at runtime.
 *
 * An index typed into `psql` works until the next environment: it is in no
 * revision, so a fresh database has the slow plan and nothing says why. The
 * ORM/DB comparison catches the drift (planted: a hand-made
 * `ix_probe_hand_made` failed `alembic check` at once), and this catches the
 * other half - application code that issues DDL of its own, where no
 * comparison would ever see it. `LedgerStage` is the one exception: its stage
 * table is a temporary of the pass that creates and drops it, built through
 * SQLAlchemy's `CreateTable`/`DropTable` rather than a string.
 */
function checkSchemaDdlIsMigratedOnly(): string[] {
  const issues: string[] = [];
  const appDir = join(projectRoot, "backend", "app");
  if (!existsSync(appDir)) return issues;
  const ddl = /\b(CREATE|ALTER|DROP)\s+(INDEX|TABLE|COLUMN|CONSTRAINT|TYPE)\b/i;
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "__pycache__") walk(path);
        continue;
      }
      if (!entry.name.endsWith(".py")) continue;
      const content = readFileSync(path, "utf-8");
      for (const [index, line] of content.split("\n").entries()) {
        if (!ddl.test(line)) continue;
        // A comment naming DDL is prose; only a statement the app would run counts.
        if (/^\s*#/.test(line)) continue;
        issues.push(
          `app/${relative(appDir, path)}:${index + 1}: issues schema DDL (${line.trim().slice(0, 60)}) ` +
            "- an index or a column lives on the model and reaches a database through a " +
            "migration; DDL from application code is in no revision, so the next environment " +
            "is built without it and nothing says so",
        );
      }
    }
  };
  walk(appDir);
  return issues;
}

/**
 * A changed CHECK vocabulary needs a revision that names the constraint.
 *
 * `alembic check` never reads a CHECK body, so a model whose
 * `CheckConstraint("status IN (...)")` gained a value is in sync by every
 * autogenerate reading while the database still refuses that value. Measured:
 * SKIPPED was added to `ck_batch_run_status` in the model, the
 * schema and the TypeScript union, every gate passed, and the first run that
 * ended SKIPPED was rejected by the database — its ending was never written
 * and two derive runs sat RUNNING for ever.
 *
 * Compared against the upstream revision of the model, not against the diff's
 * own lines: the value list and the constraint's name sit on different lines of
 * the same declaration, so a line-level reading saw a changed set with no name
 * beside it and stayed silent. Parsing both sides asks the only question worth
 * asking — which vocabulary is not the one upstream has.
 */
function checkChangedVocabulariesAreMigrated(upstream: string | null): string[] {
  if (upstream === null) return [];
  const changed: string[] = [];
  for (const vocabulary of listClosedVocabularies()) {
    const path = join("backend", vocabulary.file);
    const shown = spawnSync("git", ["show", `${upstream}:${repositoryPrefix()}${path}`], {
      cwd: projectRoot,
      encoding: "utf-8",
    });
    // A model this branch adds has no upstream side, and its constraint is
    // created by the revision that creates the table.
    if (shown.status !== 0) continue;
    const before = parseClosedVocabularies(String(shown.stdout), vocabulary.file).find(
      (candidate) => candidate.name === vocabulary.name,
    );
    if (before === undefined) continue;
    const same =
      before.values.size === vocabulary.values.size &&
      [...vocabulary.values].every((value) => before.values.has(value));
    if (!same) changed.push(vocabulary.name);
  }
  if (changed.length === 0) return [];

  const carried = new Set<string>();
  for (const filename of readdirSync(versionsDir)) {
    if (!filename.endsWith(".py")) continue;
    // A grandfathered revision is history, not this branch's work: it names
    // every constraint the baseline created, so counting it carried every
    // changed vocabulary and the check could never fire.
    if (isGrandfatheredMigration(filename)) continue;
    if (isPushedMigration(join("backend", "alembic", "versions", filename))) continue;
    const content = readFileSync(join(versionsDir, filename), "utf-8");
    for (const name of changed) {
      if (content.includes(name)) carried.add(name);
    }
  }
  return changed
    .filter((name) => !carried.has(name))
    .sort()
    .map(
      (name) =>
        `${name}: the model's CHECK vocabulary changed on this branch but no unpushed revision ` +
        "names the constraint — autogenerate does not compare a CHECK body, so the database " +
        "keeps the old set until a revision drops and recreates it",
    );
}

/**
 * 본문이 integration 테이블 이름을 한 번이라도 드는가. 안 들면 파일명의 `integration` 은 주제어일 뿐이다(예: 오래된 호출 기록을
 * 지우는 잡의 스케줄 시드) — 실측(r7·r8, 두 검사): 그런 파일을 integration 시드로 읽고 이름을 바꾸라거나 integration 테이블을
 * 묶으라 해서 세션이 파일명을 비틀어 피했다. 이름을 변수에 담은 진짜 integration 시드는 문자열로 이름을 드니 여전히 걸린다.
 */
function namesIntegrationTable(content: string): boolean {
  return /\bintegration_(?:provider|secret|operation|field)\b/.test(content);
}

export function checkMigrationPolicy(): string[] {
  if (!existsSync(versionsDir)) return [];

  const upstream = getUpstream();
  const state = upstream === null ? null : upstreamState(upstream);

  const issues: string[] = [
    ...checkSchemaDdlIsMigratedOnly(),
    ...checkChangedVocabulariesAreMigrated(upstream),
  ];
  for (const filename of readdirSync(versionsDir)) {
    if (!filename.endsWith(".py")) continue;
    if (isGrandfatheredMigration(filename)) continue;

    const path = join(versionsDir, filename);
    const content = readFileSync(path, "utf-8");
    const tables = extractTables(content);
    const touchesIntegrationTable = [...tables].some((table) => table.startsWith("integration_"));
    const declaresIntegrationMigration = filename.includes("_integration_");
    if (touchesIntegrationTable && !declaresIntegrationMigration) {
      issues.push(`${filename}: integration-table migration filename must include _integration_`);
    }
    if (declaresIntegrationMigration && !touchesIntegrationTable && namesIntegrationTable(content)) {
      issues.push(`${filename}: no integration_* table is resolvable in this file — bind the target as ` +
          "`x = table(\"integration_operation\")` (lower-case sa.table); the filename says _integration_ " +
          "but nothing in the body reads as an integration table");
    }

    // A `_correct_` revision UPDATEs columns of a row a seed already wrote, and
    // that is the whole reason it exists: a provider `_replace_` deletes the row
    // first, and `integration_operation.provider_id` is ON DELETE CASCADE — the
    // replace erased an operation seeded before it exactly that way. A delete inside a correction is the cascade coming back, so it is
    // checked whether the file is pushed or not.
    if (/_correct_.*_integration_/.test(filename)) {
      const upgrade = /\ndef upgrade\(\) -> None:\n([\s\S]*?)(?=\ndef |$)/.exec(content);
      if (upgrade !== null && PROVIDER_DELETE.test(upgrade[1])) {
        issues.push(
          `${filename}: a _correct_ revision deletes rows — correct a seeded row with an ` +
            "UPDATE in place, because integration_operation.provider_id is ON DELETE CASCADE",
        );
      }
    }

    const relativePath = `backend/alembic/versions/${filename}`;
    if (state !== null && state.pushed.has(relativePath)) {
      if (state.modified.has(relativePath)) {
        issues.push(`${filename}: pushed migration is immutable — create a new revision instead`);
      }
      continue;
    }

    // Layout is checked here, below the immutability gate: a pushed revision
    // cannot be reshaped without rewriting applied history, so the standard
    // binds the revisions still being written.
    issues.push(...checkMigrationLayout(filename, content));
    issues.push(...checkRenameCarriesItsPrimaryKey(filename, content));

    // Raw SQL only. The ban exists because a SQL string cannot be read for its
    // scope — but `op.execute(schedules.update()...)` is a statement over a
    // `sa.table(...)` declared in this same file, which `TABLE_PATTERNS` already
    // counts, so it is exactly as verifiable as `bulk_insert`. Without the
    // distinction there was no way at all to *change* a seeded row: inserting
    // one is allowed, correcting one was not, and a renamed job code had to
    // choose between the seed and the policy.
    if (RAW_EXECUTE_PATTERN.test(content)) {
      issues.push(
        `${filename}: unpushed migration uses unscoped raw operations — a SQL string cannot be read for ` +
          "the table it touches; declare the table with `sa.table(...)` in this file and use `op.bulk_insert(t, rows)` " +
          "or `op.execute(t.update()/t.delete()...)`, or `op.drop_constraint` + `op.create_check_constraint` for a CHECK",
      );
      continue;
    }

    // A mixin column is a unit of its own. `AuditMixin` puts `created_by` and
    // `updated_by` on 54 tables, and its width is one decision: widening it one
    // table per revision is 54 revisions of that decision, any subset of which
    // leaves a database where a value fits in one table and not the next
    // (measured: a `batch:sync_<domain>_ledger_<feed>` actor at 57 characters
    // against a 50-wide column). Such a revision names the
    // mixin and reads its tables off the database, so it names no table here.
    if (MIXIN_MIGRATION.test(content)) continue;

    // A library's schema is a unit of its own, as a mixin is: it names no table.
    if (tables.size === 0 && SCHEMA_MIGRATION.test(content)) continue;

    // Schema and data migrations both target exactly one table. `table(...)`
    // declarations make a bulk seed's target explicit to this checker.
    // 두 경우 모두 고치는 길을 말한다 — 개수만 말하던 문구에 세션이 무엇을 바꿀지 몰랐다.
    if (tables.size > 1) {
      issues.push(
        `${filename}: unpushed migration must target exactly one table (found ${[...tables].sort().join(", ")}) — ` +
          "split it into one revision per table, each chained to the previous by down_revision",
      );
    } else if (tables.size === 0) {
      issues.push(
        `${filename}: unpushed migration must target exactly one table (found none) — name the ` +
          'table as a string literal: the first argument of op.create_table/add_column/alter_column(...) ' +
          '("<table>", ...), or `sa.table("<table>", sa.column(...))` declared in this file for a ' +
          "data change; a table name held in a variable is not read",
      );
    }
  }

  // Read across files, not per file: the defect is two rows, and each of them is
  // legal on its own.
  issues.push(...listProvidersSharingAHost());

  // A run is atomic per migration, or a failure leaves the pointer and the rows
  // disagreeing — and the next upgrade then fails on a constraint that describes
  // nothing about the migrations. Measured: a partly-applied `downgrade base`
  // produced exactly that, and the phantom defect it implied cost half an hour.
  const envPath = join(projectRoot, "backend", "alembic", "env.py");
  if (existsSync(envPath)) {
    const env = readFileSync(envPath, "utf-8");
    if (!/transaction_per_migration\s*=\s*True/.test(env)) {
      issues.push(
        "alembic/env.py: context.configure must set transaction_per_migration=True — " +
          "without it a failed multi-step run commits part of the chain and leaves the " +
          "version pointer describing a database that does not exist",
      );
    }
  }

  return issues;
}

/**
 * The ref that says which revisions are already published.
 *
 * `@{upstream}` is the answer on a developer's branch, and nothing at all in a
 * CI clone: that checkout is detached at a commit, so the tracking branch does
 * not exist and every revision in the repository's history looked unpushed.
 * Measured - the first gate run inside the CI container reported eighteen
 * failures against migrations written months ago, because the "still being
 * written" rules were applied to all of them.
 *
 * So the remote's own branch is the fallback, which a clone always has. Null
 * only when there is no remote at all, and the caller treats that as "cannot
 * tell" rather than "nothing is published".
 */
function getUpstream(): string | null {
  const tracking = spawnSync("git", ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"], {
    cwd: projectRoot,
    encoding: "utf-8",
  });
  if (tracking.status === 0) return tracking.stdout.trim();
  for (const ref of ["origin/HEAD", "origin/main"]) {
    const exists = spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], {
      cwd: projectRoot,
      encoding: "utf-8",
    });
    if (exists.status === 0) return ref;
  }
  return null;
}

/**
 * Which migrations exist upstream, and which of those differ from the working
 * tree — two set queries instead of one `git show` per file. The per-file form
 * spawned 51 git processes and measured ~470ms on every mutating tool result.
 * Keyed by the upstream commit, so a push invalidates it immediately.
 */
function upstreamState(upstream: string): { pushed: Set<string>; modified: Set<string> } {
  const head = spawnSync("git", ["rev-parse", upstream], { cwd: projectRoot, encoding: "utf-8" });
  const key = `${upstream}@${head.status === 0 ? head.stdout.trim() : "unknown"}`;
  const cached = upstreamCache.get(key);
  if (cached !== undefined) return cached;

  const listed = spawnSync(
    "git",
    ["ls-tree", "-r", "--name-only", upstream, "--", MIGRATIONS_PATH],
    { cwd: projectRoot, encoding: "utf-8" },
  );
  const changed = spawnSync(
    "git",
    // `--relative`, because `diff` names paths from the repository root while
    // `ls-tree` names them from the working directory - and the two sets are
    // compared against the same project-relative path.
    ["diff", "--relative", "--name-only", upstream, "--", MIGRATIONS_PATH],
    { cwd: projectRoot, encoding: "utf-8" },
  );
  const state = {
    pushed: new Set(splitLines(listed.status === 0 ? listed.stdout : "")),
    modified: new Set(splitLines(changed.status === 0 ? changed.stdout : "")),
  };
  upstreamCache.set(key, state);
  return state;
}

/**
 * Where this project sits inside its git repository - `""` when the project is
 * the repository, `"<dir>/"` when it is a directory of a larger one.
 *
 * `git show <rev>:<path>` reads the path from the repository root whatever the
 * working directory is. Measured: in a project nested one directory down, every
 * `git show` of a model exited 128, and the vocabulary check read that as "a
 * model this branch adds" and compared nothing - silently, on every run.
 */
let cachedPrefix: string | null = null;
function repositoryPrefix(): string {
  if (cachedPrefix !== null) return cachedPrefix;
  const shown = spawnSync("git", ["rev-parse", "--show-prefix"], { cwd: projectRoot, encoding: "utf-8" });
  const prefix: string = shown.status === 0 ? String(shown.stdout).trim() : "";
  cachedPrefix = prefix;
  return prefix;
}

function splitLines(output: string): string[] {
  return output.split("\n").map((line: string) => line.trim()).filter(Boolean);
}

function extractTables(content: string): Set<string> {
  const tables = new Set<string>();
  for (const pattern of TABLE_PATTERNS) {
    for (const match of content.matchAll(pattern)) {
      tables.add(match[1]);
    }
  }
  // A rename leaves one table under a new name, so it counts once - under the
  // name it leaves behind. The old name has to be *removed*: the index and
  // constraint rebuilds a rename needs name the table on both sides of it (the
  // downgrade recreates them under the old name), and counting those read one
  // renamed table as two.
  const upgrade = content.split("def downgrade")[0];
  for (const match of upgrade.matchAll(RENAME_PATTERN)) {
    tables.delete(match[1]);
    tables.add(match[2]);
  }
  return tables;
}

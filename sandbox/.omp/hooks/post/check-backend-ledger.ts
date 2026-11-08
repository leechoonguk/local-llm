import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { layerFiles } from "../lib/backend-layout.ts";
import { touchesPath } from "../lib/hook-scope.ts";
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readdirSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join, relative } from "node:path";
import { buildSafeWarning, wrapWarning, resetSuppression } from "../lib/hook-safety-guard.ts";
import { guarded } from "../lib/hook-visibility.ts";
import { MUTATING_TOOLS } from "../lib/hook-mutating-tools.ts";
import { resolveProjectRoot } from "../lib/hook-project-root.ts";
import { printRuleHint } from "../lib/hook-rule-hint.ts";
import {
  listIntegrationCallerInputs,
  listIntegrationOperationCodes,
  listIntegrationOperations,
  listIntegrationProviderCodes,
  listIntegrationResponseKeys,
} from "../lib/backend-migration-policy.ts";
import { feedsOf, listLedgerFeeds, type LedgerFeed } from "../lib/backend-ledger-feeds.ts";
import { listDerivations, type Derivation } from "../lib/backend-derivations.ts";

/**
 * Check-Backend-Ledger Post Hook
 *
 * After tool execution, validates the feed → ledger → derived chain of
 * .omp/rules/backend-ledger.md:
 *   1. A ledger job (`sync_<domain>_ledger_<table>.py`, one per ledger) states one
 *      provider, one window, one end code set, and a `FEED` that ties the operation
 *      it walks to the `replace_<table>_ledger` of that table's service.
 *   2. Every code it names is a row some Alembic revision seeded, of that
 *      provider, and its feeds page by one family.
 *   3. Every ledger it fills reads every key its feed answers, and no other.
 *   4. A sync walks positions - a filter would import a subset.
 *   5. The reverse: every seeded operation that pages is a feed some provider
 *      job walks - an integration target is a ledger.
 *   6. Every derived table is a `Derivation` of some derive job, rebuilt by
 *      its own service; a derivation reads ledgers only and its rebuild has
 *      the one signature the job calls.
 *   7. A wire type for a non-string field passes a value that is not a portal
 *      string on to the field; a text wire type reads it as absent, not as its str().
 *
 * The job shape itself (module = function = registry key = seeded row, steps,
 * knobs, the schedule table) is check-backend-batch.
 *
 * This is a read-only check — it does NOT block tool calls.
 * Log issues for the user to address.
 */
const projectRoot = resolveProjectRoot();

export default function checkBackendLedger(pi: ExtensionAPI): void {
  pi.on("tool_result", (event: { toolName?: string; content?: Array<{ type: string; text?: string }> }) => guarded("check-backend-ledger", event, () => {
    if (event.toolName && !MUTATING_TOOLS.has(event.toolName)) return;
    if (!touchesPath(event, ["backend/"])) return;

    const issues = checkBackendLedgerSync();
    if (issues.length === 0) {
      resetSuppression("check-backend-ledger");
      return;
    }
    const warning = buildSafeWarning(
      event.toolName,
      "check-backend-ledger",
      issues,
      "run make check-backend-ledger for details",
    );
    if (warning === null) return;
    console.error(warning);
    return { content: wrapWarning(warning, event.content, "check-backend-ledger") };
  }));
}

function checkBackendLedgerSync(): string[] {
  const issues: string[] = [];
  const backendApp = join(projectRoot, "backend", "app");
  const batchDir = join(backendApp, "batch");
  if (!existsSync(batchDir)) return ["backend/app/batch/ directory not found"];

  for (const f of layerFiles(batchDir)) {
    if (f.includes("/") || f === "__init__.py") continue;
    const content = readFileSync(join(batchDir, f), "utf-8");
    const feeds = feedsOf(content, f.replace(/\.py$/, ""));

    // 1. A provider job states its provider, its window and its feeds.
    issues.push(...checkProviderJobShape(f, content, feeds));
    // 2. And the configuration it names exists in a migrated database.
    issues.push(...checkSeededConfiguration(f, feeds));
    // 3. And every ledger it fills reads every key its feed answers, through the wire types.
    for (const feed of feeds) {
      issues.push(...checkLedgerReadsTheContract(feed));
      issues.push(...checkLedgerValidatesThroughWireTypes(feed));
    }
    // 4. And it walks positions - a filter would import a subset.
    issues.push(...checkSyncWalksPositions(f, content, feeds));
  }

  // 5. Across every job: each seeded paging operation is somebody's feed.
  issues.push(...checkEveryPagingOperationIsAFeed());

  // 6. And each derived table is somebody's derivation, read off ledgers only.
  const derivations = listDerivations(backendApp);
  issues.push(...checkEveryDerivedTableIsRebuilt(derivations));
  issues.push(...checkDerivationContract(derivations));

  // 7. And no portal's own fact is a constant in the code that walks it.
  issues.push(...checkPortalFactsAreConfiguration(backendApp));

  // 8. And a wire type reads the portal's strings without refusing the API's values.
  issues.push(...checkWireTypesPassNonStrings(backendApp));

  return issues;
}

/**
 * A ledger job is `app/batch/sync_<table>.py`, and it holds one feed.
 *
 * One job, one ledger: the module's name is the table it fills
 * (`sync_library_ledger_title` → `library_ledger_title`), its `FEED` is the one
 * operation it walks, and its four constants say which provider, how wide a
 * window, what the portal answers past the last row, and who the rows say
 * wrote them. The walk itself is `sync_ledger`'s, where the pinned ledger
 * session, the steps and the failure live.
 *
 * The portal decided the shape. A portal measured shut for its own working day
 * answered an error to every service and every key from 09:00 to 19:00, so a
 * night was fourteen hours and that provider's feeds about eighteen - which no order
 * of one tuple fits. Separate jobs take separate nights. What the provider
 * still owns is its turn: the jobs of one provider are serialised by the
 * scheduler (`JOB_PROVIDERS`), one at a time.
 *
 * - The service a feed names is imported from `app.services.<domain>.<table>`,
 *   and the method it hands over is that table's `replace_<table>_ledger` -
 *   the only path through `LedgerStage`, whose floor refuses a pass that came
 *   back empty or lost half the ledger.
 * - The call passes the module's own constants, so a job cannot page or end
 *   differently from what its own header says.
 */
function checkProviderJobShape(file: string, content: string, feeds: LedgerFeed[]): string[] {
  const delegates = /\bsync_ledger\(/.test(content);
  const named = /^sync_[a-z0-9_]+\.py$/.test(file);
  if (!delegates && !named && feeds.length === 0) return [];
  const issues: string[] = [];
  const stem = file.replace(/\.py$/, "");

  if (feeds.length === 0) {
    issues.push(
      `app/batch/${file}: no FEED - a ledger job is one Feed(<operation>, <Service>, ` +
        "<Service>.replace_<table>_ledger), the ledger it fills",
    );
  }
  if (feeds.length > 1) {
    issues.push(
      `app/batch/${file}: names ${feeds.length} feeds - one job walks one feed, because a night ` +
        "holds one walk and the portal's night is fourteen hours",
    );
  }
  for (const [required, why] of [
    ["PROVIDER_CODE", "the provider a job reads is a seeded code, never a URL"],
    ["PAGE_SIZE", "the window this feed is walked at, measured"],
    ["END_CODES", "what the portal answers past its last row"],
    ["SYNCED_BY", "the rows say which job wrote them"],
  ] as const) {
    if (new RegExp(`^${required}\\s*(?::[^=]*)?=`, "m").test(content)) continue;
    issues.push(`app/batch/${file}: no ${required} - ${why}`);
  }
  // Read off the code, not the prose: the docstring names what the job refuses.
  const code = content.replace(/"""[\s\S]*?"""/g, "").replace(/#[^\n]*/g, "");
  for (const retired of ["MAX_PAGE_SIZE", "DEFAULT_MAX_", "total_count", "find_checkpoint"]) {
    if (!code.includes(retired)) continue;
    issues.push(
      `app/batch/${file}: mentions ${retired} - a pass is the whole feed every night; the ` +
        "floor in LedgerStage is the only guard, and there is no cursor, ceiling or count",
    );
  }
  // And the five names are *all* a job may declare. The blacklist above retires
  // the knobs this layer already had; a whitelist is what closes the class they
  // belong to - every fact about a service (its width, its quota codes, how its
  // feed is addressed) lives on the operation row, so a job with a sixth
  // constant is a portal fact that walked back into the code. Measured: the
  // coordinate arrived exactly that way, as a year on the path all 28 jobs
  // share, and nothing refused it.
  const OWNED = new Set(["PROVIDER_CODE", "PAGE_SIZE", "END_CODES", "SYNCED_BY", "FEED"]);
  for (const declaration of code.matchAll(/^([A-Z][A-Z0-9_]*)\s*(?::[^=\n]*)?=/gm)) {
    if (OWNED.has(declaration[1])) continue;
    issues.push(
      `app/batch/${file}: declares ${declaration[1]} - a ledger job owns five names ` +
        "(PROVIDER_CODE, PAGE_SIZE, END_CODES, SYNCED_BY, FEED); anything else it would " +
        "state about a service belongs on that service's integration_operation row, where " +
        "the walk reads it",
    );
  }

  for (const feed of feeds) {
    if (feed.table === "") {
      issues.push(
        `app/batch/${file}: ${feed.operation} names ${feed.service}, which is not imported from ` +
          "app.services.<domain>.<table> - the ledger a feed fills is a domain's table",
      );
      continue;
    }
    // The `ledger_` prefix is on the table because the table is one
    // (`library_ledger_title`, rule://backend-relations); saying it again in the
    // method would read `replace_ledger_title_ledger`.
    const replace = `replace_${feed.table.replace(/^ledger_/, "")}_ledger`;
    if (feed.replace !== replace) {
      issues.push(
        `app/batch/${file}: ${feed.operation} replaces through ${feed.service}.${feed.replace}, ` +
          `but ${feed.service} is app/services/${feed.domain}/${feed.table}.py - the method is ` +
          `${replace}, the one path through LedgerStage and its floor`,
      );
    }
    const expected = `sync_${feed.domain}_${feed.table}`;
    if (stem !== expected) {
      issues.push(
        `app/batch/${file}: fills ${feed.domain}_${feed.table} but is called '${stem}' - a ledger ` +
          `job is named after the ledger it owns, so this file is app/batch/${expected}.py`,
      );
    }
    if (!new RegExp(`^SYNCED_BY\\s*=\\s*"batch:${expected}"`, "m").test(content)) {
      issues.push(
        `app/batch/${file}: SYNCED_BY does not read "batch:${expected}" - the rows of a ledger ` +
          "name the job that wrote them, and the job is named after the ledger",
      );
    }
  }

  if (!delegates && feeds.length > 0) {
    issues.push(
      `app/batch/${file}: does not call sync_ledger - the walk, the pinned ledger session, the ` +
        "step per window and the failure are one body every ledger job shares",
    );
  }
  for (const call of content.matchAll(/sync_ledger\(([\s\S]*?)\n\s*\)/g)) {
    for (const [what, constant] of [
      ["the provider", "PROVIDER_CODE"],
      ["its feed", "FEED"],
      ["its actor", "SYNCED_BY"],
      ["its window", "page_size=PAGE_SIZE"],
      ["its end rule", "end_codes=END_CODES"],
    ] as const) {
      if (call[1].includes(constant)) continue;
      issues.push(
        `app/batch/${file}: the sync_ledger call does not pass ${constant} - ${what} is the ` +
          "module's own constant, so the header and the walk cannot disagree",
      );
    }
  }
  return issues;
}


/**
 * The provider and every operation a job names must be rows a revision inserts,
 * and the operations must page the same way.
 *
 * `PROVIDER_CODE` and each feed's operation are strings resolved at 03:00
 * against `integration_provider` / `integration_operation`. Nothing else in the
 * stack connects them: the job type-checks, its tests script the seam and never
 * look the codes up, and every gate stays green - measured, by pointing a job at
 * `search-ghost-material` and running the whole suite. The failure surfaces once
 * a night, in a scheduler log, as configuration that does not exist.
 *
 * The family is a provider fact too: the job asks every feed for windows of
 * `PAGE_SIZE` and reads the end the same way, which only holds when the feeds
 * page by the same keys. A feed of the other family in the tuple would be
 * asked for `range_start` by a walk that sends `page_no`.
 *
 * Read from the migrations rather than the database, so a fresh clone answers
 * the same as the machine that already ran `migrate`.
 */
function checkSeededConfiguration(file: string, feeds: LedgerFeed[]): string[] {
  if (feeds.length === 0) return [];
  const issues: string[] = [];
  const providers = listIntegrationProviderCodes();
  const operations = listIntegrationOperationCodes();
  const inputs = listIntegrationCallerInputs();

  const [{ provider }] = feeds;
  if (provider !== "" && !providers.includes(provider)) {
    issues.push(
      `app/batch/${file}: PROVIDER_CODE '${provider}' is seeded by no migration - a job whose ` +
        "integration_provider row does not exist runs once a night and fails on " +
        `configuration, not on data (seeded: ${providers.join(", ") || "none"})`,
    );
  }
  const families = new Map<string, string>();
  const seededOperations = listIntegrationOperations();
  const providerOf = new Map(seededOperations.map((op) => [op.code, op.provider]));
  // A file door (response_format CSV) is one request for the whole feed, read
  // in chunks of page_size: it has no window to widen and is walked anyway.
  const formatOf = new Map(seededOperations.map((op) => [op.code, op.format]));
  for (const feed of feeds) {
    if (!operations.includes(feed.operation)) {
      issues.push(
        `app/batch/${file}: feed '${feed.operation}' is seeded by no migration - a job whose ` +
          "integration_operation row does not exist runs once a night and fails on " +
          `configuration, not on data (seeded: ${operations.join(", ") || "none"})`,
      );
      continue;
    }
    const owner = providerOf.get(feed.operation) ?? null;
    if (owner !== null && provider !== "" && owner !== provider) {
      issues.push(
        `app/batch/${file}: feed '${feed.operation}' is an operation of '${owner}', not of ` +
          `'${provider}' - the walk resolves (provider, operation) as a pair, and a job ` +
          "walks its own provider's feeds",
      );
    }
    const keys = inputs.get(feed.operation) ?? [];
    const family = formatOf.get(feed.operation) === "CSV"
      ? "FILE"
      : keys.includes("range_start") ? "RANGE" : keys.includes("page_no") ? "PAGE" : "none";
    families.set(feed.operation, family);
  }
  const distinct = new Set(families.values());
  if (distinct.size > 1) {
    const listed = [...families].map(([operation, family]) => `${operation}=${family}`).join(", ");
    issues.push(
      `app/batch/${file}: its feeds page by different families (${listed}) - one provider job ` +
        "asks every feed for the same window, so a feed of another family belongs to another job",
    );
  }
  if (distinct.has("none")) {
    const unpaged = [...families].filter(([, family]) => family === "none").map(([op]) => op);
    issues.push(
      `app/batch/${file}: ${unpaged.join(", ")} seeds no paging keys (range_start or page_no) - ` +
        "a feed a walk cannot window is not a feed",
    );
  }
  return issues;
}

/**
 * A ledger's `from_record` and its feed's seeded record keys agree, both ways.
 *
 * The mapping is a list of `record.get("<key>")` calls, and nothing types it:
 * `record` is a `Mapping[str, object]`, so a misspelt key reads `None`, the
 * column is stored NULL on every record forever, and the run reports success.
 * The reverse drift is quieter still - a key added to the seed that the ledger
 * never reads is simply data the sync drops.
 *
 * A key the ledger declines on purpose (`row_no`, the record's position inside
 * its page) is declared in an `UNSTORED_KEYS` set beside `from_record`, with
 * the reason, so the decline is a decision the check can read rather than an
 * omission it cannot tell from a mistake.
 *
 * Per feed: the schema is `app/schemas/<domain>/<table>.py`, the service's
 * sibling, and the keys are the ones the feed's operation answers.
 */
function checkLedgerReadsTheContract(feed: LedgerFeed): string[] {
  if (feed.table === "") return [];
  const seeded = listIntegrationResponseKeys().get(feed.operation);
  const schemaPath = join(projectRoot, "backend", "app", "schemas", feed.domain, `${feed.table}.py`);
  if (!existsSync(schemaPath)) return [];
  const schema = readFileSync(schemaPath, "utf-8");
  const label = `app/schemas/${feed.domain}/${feed.table}.py`;
  const issues: string[] = [];
  if (seeded === undefined || seeded.length === 0) {
    // A walked feed whose seed reads as answering nothing is the reader's
    // defect, not a pass: measured on the first screen feed, whose selectors
    // matched no pointer pattern, so every key it read went unchecked.
    // 예전 문구("or the reader is wrong")는 검사를 고치라는 말로 읽혔다 — 시드가 가져야 할 형태를 말한다.
    // 목록이 있는데 키가 대문자라 하나도 안 읽힌 경우(r7, 9분 — 모델이 검사 정규식을 node -e 로 재현했다)도 말한다.
    return [
      `${label}: the field seed of ${feed.operation} reads as answering no RESPONSE rows - ` +
        "a walked feed has columns; the operation's *_integration_field.py migration (the one " +
        "whose OPERATION_ID = uuid5(…) names this operation) must declare a module-level " +
        "`RESPONSE_ROWS = [` list, closed by `]` at column 0, of one " +
        "`('<snake_key>', '<wire path or selector>', …)` tuple per answered column with " +
        "single-quoted strings, as the existing field seeds do. If that list is already there, its tuples did not " +
        "read: the first element must be a lower-case snake_case key (`'item_code'`, not `'ITEM_CODE'`) in single quotes",
    ];
  }

  const read = new Set([...schema.matchAll(/record\.get\("([a-z0-9_]+)"\)/g)].map((m) => m[1]));
  const unstored = new Set(
    [...(/^UNSTORED_KEYS\s*=\s*frozenset\(\{([^}]*)\}\)/m.exec(schema)?.[1] ?? "").matchAll(/"([a-z0-9_]+)"/g)]
      .map((m) => m[1]),
  );
  // 필드 키 = 원장 열: 시드의 키가 곧 레코드의 키이자 모델 열이다(형제는 전부 `"copy_count": record.get("copy_count")`).
  // 측정(decks/harness-history): r133 ledger 가 시드 키를 와이어 이름(`pklt_cd`)으로 지어 `"parking_lot_code": key_text(record.get("pklt_cd"))`
  // 로 옮겼다 — 시드와 from_record 는 서로 맞아 위 대조를 통과했지만, 정식 키로 레코드를 넘기는 호출은 키를 못 읽어 전량을 건너뛰었다.
  const viaVariable = new Map(
    [...schema.matchAll(/^\s+(\w+)\s*=\s*[\w.]*\(?\s*record\.get\("([a-z0-9_]+)"\)/gm)].map((m) => [m[1], m[2]]),
  );
  const renamed: string[] = [];
  for (const m of schema.matchAll(/^\s+"([a-z0-9_]+)":\s*(?:[\w.]*\(\s*)?(?:record\.get\("([a-z0-9_]+)"\)|(\w+)\s*[,)])/gm)) {
    const key = m[2] ?? viaVariable.get(m[3] ?? "");
    if (key !== undefined && key !== m[1]) renamed.push(`"${key}" -> "${m[1]}"`);
  }
  if (renamed.length > 0) {
    issues.push(
      `${label}: from_record stores record keys under other column names (${renamed.join(", ")}) - the field key is the ledger ` +
        "column (the RESPONSE field seed's key, the record's key and the model column are one name, as in the sibling ledgers), " +
        "so a caller that hands a record keyed by the column is read as missing it; rename each seed key to its column and " +
        "read record.get(\"<column>\")",
    );
  }
  // 두 문구는 고치는 길을 말한다 — 결과만 말하던 문구에 세션이 고칠 곳을 찾지 못하고 같은 위반을 되풀이했다.
  for (const key of read) {
    if (seeded.includes(key)) continue;
    issues.push(
      `${label}: from_record reads "${key}", which ${feed.operation} never answers - the column ` +
        `is NULL on every record and the sync reports success; read one of the keys its ` +
        `RESPONSE_ROWS answers (${seeded.join(", ")}) or add a ('${key}', …) row to that seed`,
    );
  }
  for (const key of seeded) {
    if (read.has(key) || unstored.has(key)) continue;
    issues.push(
      `${label}: ${feed.operation} answers "${key}" and the ledger neither stores it nor declines ` +
        `it in UNSTORED_KEYS - data dropped on the floor, or a column that was never added; ` +
        `store it with record.get("${key}") in from_record (and its model column), or, if it is ` +
        `declined on purpose, list "${key}" in a module-level ` +
        `\`UNSTORED_KEYS = frozenset({"${key}", …})\` in this file with a comment saying why`,
    );
  }
  return issues;
}

/**
 * A ledger's `from_record` hands the raw record to `model_validate`; the field
 * types do the reading.
 *
 * Eleven ledgers once wrapped every column in `source_text(record.get(...))` -
 * two hundred calls to a helper that laundered `object` into `str | None` for
 * the type checker and normalised nothing the type could not. The wire dialect
 * is a set of `Annotated` types in `schemas/<provider>.py` (`LibraryPortalText`,
 * `LibraryPortalDatetime`), the mutable model extends the provider's record base, and
 * `from_record` builds through `model_validate` so a raw `record.get("key")`
 * reaches a typed field. A schema that wraps or calls a public parse helper is
 * a second dialect beside the first, and the two drift a timezone apart.
 */
function checkLedgerValidatesThroughWireTypes(feed: LedgerFeed): string[] {
  if (feed.table === "") return [];
  const schemaPath = join(projectRoot, "backend", "app", "schemas", feed.domain, `${feed.table}.py`);
  if (!existsSync(schemaPath)) return []; // existence-ok: the contract check reports the missing schema
  const schema = readFileSync(schemaPath, "utf-8");
  const label = `app/schemas/${feed.domain}/${feed.table}.py`;
  const issues: string[] = [];
  const fromRecord = /def from_record\([\s\S]*?(?=\n    (?:@|def )|\nclass |\n\n\n|\s*$)/.exec(schema)?.[0] ?? "";
  if (fromRecord === "") return [`${label}: no from_record - a ledger schema validates one provider record`];
  if (!/\bcls\.model_validate\(/.test(fromRecord)) {
    issues.push(
      `${label}: from_record does not build through cls.model_validate - a raw record.get() reaches ` +
        "a typed field there; a constructor call needs every value pre-parsed by hand",
    );
  }
  for (const call of fromRecord.matchAll(/(?<!cls\.)\b(\w+)\(\s*record\.get\(/g)) {
    // A module-private helper for one column's own oddity (`_amount`, thousands
    // separators in a numeric field) and the record base's own key guard
    // (`cls.key_text`) are the two readers a column may pass through.
    if (/^_/.test(call[1])) continue;
    issues.push(
      `${label}: from_record wraps record.get() in ${call[1]}() - the wire dialect is the field's ` +
        "Annotated type (schemas/<provider>.py), not a helper called per column",
    );
  }
  return issues;
}

/**
 * A pass walks positions; it never sends a filter.
 *
 * A portal operation may seed optional caller inputs beside its paging keys -
 * `changed_from`, `last_updated_from`, a subject code, a branch code. Each
 * reads a *subset*, and a subset is not a ledger: a job that sent
 * `changed_from` would import what changed since a date and call the ledger
 * whole. The temptation is real - measured on one portal, the unfiltered walk
 * was capped at 100 calls an hour and the date filter was not - and the answer
 * is to pay the quota in hours, which the walk's quota wait exists for.
 *
 * So the window a walk sends holds the paging family's keys and nothing the
 * seed lists as a caller input. Read as dict-key syntax (`"key":`), because the
 * job's docstring names the filters it refuses.
 */
function checkSyncWalksPositions(file: string, content: string, feeds: LedgerFeed[]): string[] {
  const paging = new Set(["range_start", "range_end", "page_no", "num_of_rows"]);
  const issues: string[] = [];
  const inputs = listIntegrationCallerInputs();
  for (const feed of feeds) {
    for (const key of inputs.get(feed.operation) ?? []) {
      if (paging.has(key)) continue;
      // The segment this feed declares is walked over *every* value it has, so
      // the union is the feed: a coordinate, not a subset (rule://backend-ledger).
      if (key === feed.segment) continue;
      if (!new RegExp(`"${key}"\\s*:`).test(content)) continue;
      issues.push(
        `app/batch/${file}: sends "${key}" to ${feed.operation} - a filter reads a subset, and a ` +
          "ledger is everything; a pass is windows of PAGE_SIZE from row 1, never a date",
      );
    }
  }
  return issues;
}

/**
 * Every seeded operation that pages is a feed of its provider's job.
 *
 * The forward checks read a job and ask whether what it names exists; this
 * one reads the seeds and asks whether what exists is walked. Without it, an
 * integration is "done" the moment its configuration is seeded and its
 * fixture recorded - and a paging operation nobody walks is a feed the
 * database never holds, which is the whole point of seeding one. Measured
 * on this tree: `search-product-classification` and `search-test-item` were
 * seeded (revision 64) and configured, and no job read either for the whole
 * life of the five-jobs design.
 *
 * Paging is the criterion, not existence: an operation without a window
 * (`range_start`/`page_no` absent from its caller inputs) is a lookup the API
 * answers per call, and a lookup has no feed to replace a ledger with. A file
 * (`response_format` CSV) is the whole feed in one answer, so it is a feed
 * by the same reasoning without carrying a window.
 */
function checkEveryPagingOperationIsAFeed(): string[] {
  const issues: string[] = [];
  const backendApp = join(projectRoot, "backend", "app");
  const feeds = listLedgerFeeds(backendApp);
  const walked = new Set(feeds.map((feed) => feed.operation));
  const inputs = listIntegrationCallerInputs();
  for (const operation of listIntegrationOperations()) {
    if (!operation.configured || walked.has(operation.code)) continue;
    const keys = inputs.get(operation.code) ?? [];
    const isFile = operation.format === "CSV";
    if (!isFile && !keys.includes("range_start") && !keys.includes("page_no")) continue;
    const provider = operation.provider ?? "its provider";
    issues.push(
      `app/batch/sync_<domain>_ledger_<table>.py: seeded operation '${operation.code}' (${provider}) ${isFile ? "is a file" : "pages"} but no Feed ` +
        "walks it - an integration target is a ledger: build the table and its " +
        "`replace_<table>_ledger` (the `ledger` skill), then add a job whose " +
        `FEED = Feed("${operation.code}", <Table>Service, <Table>Service.replace_<table>_ledger)`,
    );
  }
  return issues;
}

/**
 * Every derived table is rebuilt by some derive job, and by its own service.
 *
 * A derived table (`<domain>_*` under `models/<domain>/` without the ledger prefix,
 * rule://backend-relations) is a function of the ledgers that nothing but the
 * derive job writes: one nobody rebuilds is empty forever, and every screen
 * that reads it is green on nothing. Measured on the tree this check landed
 * on: four derived tables, and for the hours between their models and the
 * derive job they were exactly that - empty, with every other gate passing.
 *
 * The shape held: `Derivation(<Svc>, <Svc>.rebuild_<table>)` in an
 * `app/batch/derive_*.py`, `<Svc>` imported from `app.services.<domain>.<table>`,
 * the same chain a `Feed` walks (`hooks/lib/backend-ledger-feeds.ts`).
 */
function checkEveryDerivedTableIsRebuilt(derivations: Derivation[]): string[] {
  const issues: string[] = [];
  const rebuilt = new Set<string>();
  const domains = new Set<string>();
  for (const d of derivations) {
    if (d.table === "" || d.owner !== d.service || d.rebuild !== `rebuild_${d.table}`) {
      issues.push(
        `app/batch/${d.job}.py: Derivation(${d.service}, ${d.owner}.${d.rebuild}) - a derivation rebuilds ` +
          "its own table through its own service: Derivation(<Svc>, <Svc>.rebuild_<table>) " +
          "with <Svc> imported from app.services.<domain>.<table>",
      );
      continue;
    }
    for (const table of d.tables) rebuilt.add(`${d.domain}/${table}`);
    domains.add(d.domain);
  }

  // Every model beside a ledger in a domain that derives is a derived table.
  for (const domain of domains) {
    const modelsDir = join(projectRoot, "backend", "app", "models", domain);
    if (!existsSync(modelsDir)) continue; // existence-ok: the service import that named the domain fails check-backend-domain
    for (const file of layerFiles(modelsDir)) {
      if (file.includes("/") || file.startsWith("ledger_")) continue;
      const table = file.replace(/\.py$/, "");
      const content = readFileSync(join(modelsDir, file), "utf-8");
      if (!/__tablename__\s*=/.test(content) || rebuilt.has(`${domain}/${table}`)) continue;
      issues.push(
        `app/models/${domain}/${file}: derived table '${domain}_${table}' is rebuilt by no derive job - a ` +
          "derived table is a function of the ledgers and the derive job is its only writer; add " +
          `Derivation(<Svc>, <Svc>.rebuild_${table}) to DERIVATIONS of app/batch/derive_*.py`,
      );
    }
  }
  return issues;
}

/**
 * A derivation reads ledgers only, and its rebuild has the one signature.
 *
 * `DERIVATIONS` is ordered so that a *reader* of the graph finds every edge's
 * target rebuilt no later than its source; it is not a write-time dependency.
 * A derivation that scanned another derived table would make it one - correct
 * only while the tuple stays in that order, and empty the night it is
 * reordered, with every gate green. Read off the imports, not the call sites:
 * a `scan_table(` call names a loop variable as easily as a class (measured on
 * a list split, `for kind, ledger in SOURCES`), and the import list
 * cannot. A derived service imports from `app.models.<domain>` its own model
 * module and `ledger_*` modules, nothing else.
 *
 * And the registry calls `rebuild_<table>(synced_by)` by name: a service whose
 * method is spelled otherwise, or takes another argument, fails at 10:00 in
 * the executor and nowhere else.
 */
/**
 * A portal's own fact is configuration, never a constant in the code that walks it.
 *
 * Width, end codes and quota waits already live on the `integration_operation`
 * row; the last fact that did not was *how a feed is addressed*. One batch
 * module held `FIRST_SEGMENT_YEAR = 2016` - a fact about three 생산실적 services -
 * on the path all 28 jobs share, and `Feed` carried a `segment_key` that 25 jobs
 * passed as None. Neither the year nor the coordinate is knowledge the walking
 * code can have: the next provider splits its feed by something else, or by
 * nothing.
 *
 * Two shapes are refused, and both were the real ones:
 *
 * - a four-digit year used as a boundary anywhere under `app/batch/` or
 *   `app/services/batch/` - the constant this move deleted;
 * - a `Feed(...)` with more than the three elements a job owns (its operation,
 *   its service, its replace) - the tuple element this move deleted.
 *
 * Why it matters more than tidiness: a coordinate that goes missing does not
 * fail, it walks. The same feed read flat costs the square of its windows -
 * measured inside one year of I0300, 0.92 s per window at offset 0
 * against 6.36 s past 1,000,000, which is ~6 h year by year against ~48 h flat.
 */
function checkPortalFactsAreConfiguration(backendApp: string): string[] {
  const issues: string[] = [];
  // Every other domain's services are free to hold a year; only the code that asks
  // a portal is not - and these are the two directories that code lives in.
  // domain-literal: 'batch' names those directories, not a business domain.
  const dirs = [join(backendApp, "batch"), join(backendApp, "services", "batch")];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".py")) continue;
      const path = join(dir, entry.name);
      const label = `app/${relative(backendApp, path)}`;
      const lines = readFileSync(path, "utf-8").split("\n");
      // Prose may name a year - a measurement is dated, and a docstring is where
      // this codebase keeps its measurements. Code may not hold one.
      let inDocstring = false;
      for (const [index, line] of lines.entries()) {
        const fences = (line.match(/"""/g) ?? []).length;
        const wasInDocstring = inDocstring;
        if (fences % 2 === 1) inDocstring = !inDocstring;
        if (wasInDocstring || inDocstring) continue;
        const code = line.replace(/#.*$/, "");
        if (!/(?:^|[^\w."'])(?:19|20)\d{2}(?![\w."'%-])/.test(code)) continue;
        issues.push(
          `${label}:${index + 1}: a calendar year in the code that walks a feed - which ` +
            "coordinate a service is published by, and the oldest one worth asking for, are " +
            "facts about that service: they belong on its integration_operation row " +
            "(segment_key / segment_values), beside its page_size and quota_codes",
        );
      }
      const content = lines.join("\n");
      for (const feed of content.matchAll(/Feed\(([^)]*)\)/g)) {
        const elements = feed[1].split(",").map((e: string) => e.trim()).filter(Boolean);
        if (elements.length <= 3) continue;
        issues.push(
          `${label}: Feed(...) carries ${elements.length} elements - a job owns its operation, ` +
            "its service and its replace, and nothing else; how the feed is addressed is " +
            "configuration the walk reads from the operation row",
        );
      }
    }
  }
  return issues;
}

/**
 * 포털 방언의 `Annotated[int | None, BeforeValidator(_f)]` 는 포털 레코드만 읽는 게 아니다 — 같은 스키마가
 * API 요청도 받고, 그 클라이언트는 숫자를 숫자로 보낸다. 그래서 문자열이 아닌 값은 필드 자신의 파싱에
 * 넘긴다(`return None if isinstance(value, str) else value`, `_updated_at` 이 본보기). 문자열 필드용
 * `_text` 의 첫 줄(`if not isinstance(value, str): return None`)을 수치·시각 필드에 그대로 옮기면 `7` 이
 * 조용히 None 이 된다(근거: decks/harness-history).
 */
function checkWireTypesPassNonStrings(backendApp: string): string[] {
  const dir = join(backendApp, "schemas");
  if (!existsSync(dir)) return [];
  const issues: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".py")) continue;
    const source = readFileSync(join(dir, entry.name), "utf-8");
    for (const m of source.matchAll(/^(\w+)\s*=\s*Annotated\[\s*([^,\]]+?)\s*,\s*BeforeValidator\((\w+)\)/gm)) {
      const [, alias, type, fn] = m;
      const body = new RegExp(`^def ${fn}\\([\\s\\S]*?(?=\\n(?:def |class |\\w+\\s*=)|$(?![\\s\\S]))`, "m").exec(source)?.[0] ?? "";
      const guard = /if not isinstance\(value, str\):\s*\n\s*return None\b/.exec(body);
      // 짝: 문자열 필드는 거꾸로다 — 포털이 문자열 열에 보낸 숫자는 깨진 값이라 None 으로 읽는다(형제 방언 `_text` 의 첫 줄).
      // `str(value)` 로 바꿔 받으면 `1234` 가 `'1234'` 로 열에 들어간다(근거: decks/harness-history).
      if (/^str\b/.test(type)) {
        if (guard === null && /\bstr\(value\)/.test(body)) {
          issues.push(
            `app/schemas/${entry.name}: ${fn}() turns a value that is not a string into its str(), so ${alias} (${type}) ` +
              "stores a portal number as text - a non-string in a text column is a malformed value and reads as absent; " +
              "start the validator with `if not isinstance(value, str): return None`, as the sibling dialect's `_text` does",
          );
        }
        continue;
      }
      // 가드 앞에서 이미 비문자열을 넘겼으면(`if isinstance(value, int): return value`) 버리는 것은 그 나머지뿐이다.
      if (guard === null || /\breturn value\b/.test(body.slice(0, guard.index))) continue;
      issues.push(
        `app/schemas/${entry.name}: ${fn}() returns None for any value that is not a string, so ` +
          `${alias} (${type}) drops the typed value an API client sends - ` +
          "the same schema answers the API; hand a non-string on to the field " +
          "(`return None if isinstance(value, str) else value` after the empty-string read)",
      );
    }
  }
  return issues;
}

function checkDerivationContract(derivations: Derivation[]): string[] {
  const issues: string[] = [];
  for (const d of derivations) {
    if (d.table === "") continue; // reported by checkEveryDerivedTableIsRebuilt
    const path = join(projectRoot, "backend", "app", "services", d.domain, `${d.table}.py`);
    if (!existsSync(path)) continue; // existence-ok: the import that named it fails check-backend-domain
    const content = readFileSync(path, "utf-8");
    const label = `app/services/${d.domain}/${d.table}.py`;

    const models = new RegExp(`^from app\\.models\\.${d.domain}(?:\\.([a-z0-9_]+))? import ([^\\n]+)`, "gm");
    for (const hit of content.matchAll(models)) {
      const modules = hit[1] !== undefined ? [hit[1]] : hit[2].split(",").map((m: string) => m.trim().split(/\s+as\s+/)[0]);
      for (const module of modules) {
        if (module === d.table || d.tables.includes(module) || module.startsWith("ledger_")) continue;
        issues.push(
          `${label}: imports app.models.${d.domain}.${module} - a derivation is a function of the ledgers, ` +
            "and one that reads another derived table depends on the write order of DERIVATIONS, " +
            "which promises a read order only",
        );
      }
    }

    issues.push(...unreadScannedColumns(label, content));

    const signature = new RegExp(`^    async def ${d.rebuild}\\(self, synced_by: str\\) -> int:`, "m");
    if (!signature.test(content)) {
      issues.push(
        `${label}: no \`async def ${d.rebuild}(self, synced_by: str) -> int\` - the derive job calls ` +
          "every rebuild the same way, and a method spelled otherwise fails in the executor",
      );
    }
  }
  return issues;
}

/**
 * 파생 서비스가 `scan_table(..., COLUMNS, ...)` 로 원장에서 가져온 열은 행에서 읽혀야 한다 — 가져만 오고
 * `row["x"]`/`row.get("x")` 로 읽지 않는 열은 그 열에 걸린 요구(합계·조건)가 빠졌다는 뜻이다. 열 묶음을
 * 이름으로 다른 데서도 쓰면(복사 루프 `for column in COLUMNS`) 동적으로 읽는 것이라 보지 않는다.
 * 측정(decks/harness-history): r131 derived 가 `HOLDING_COLUMNS = ("copy_count",)` 를 스캔만 하고 합하지 않아
 * "행은 있어도 사본이 0/NULL 뿐인 판" 을 소장 있음으로 쳤다 — 자기 테스트는 그 경우를 짓지 않아 초록이었다.
 */
function unreadScannedColumns(label: string, content: string): string[] {
  const issues: string[] = [];
  const code = content.replace(/^\s*#.*$/gm, "").replace(/"""[\s\S]*?"""/g, "");
  const scanned = [...code.matchAll(/scan_table\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)].map(
    (call) => call[1].split(/,(?![^()]*\))/).map((a) => a.trim()).filter(Boolean)[3],
  );
  for (const arg of scanned) {
    if (arg === undefined) continue;
    let columns: string[];
    let name = "";
    if (/^[A-Z_][A-Z0-9_]*$/.test(arg)) {
      name = arg;
      const def = new RegExp(`^${name}\\s*(?::[^=]+)?=\\s*\\(([^)]*)\\)`, "m").exec(code);
      if (def === null) continue;
      // 정의·스캔 인자 말고 다른 자리에서도 이름을 쓰면 동적으로 읽는다.
      const uses = [...code.matchAll(new RegExp(`\\b${name}\\b`, "g"))].length;
      const scans = scanned.filter((a) => a === name).length;
      if (uses > 1 + scans) continue;
      columns = [...def[1].matchAll(/"([a-z_][a-z0-9_]*)"/g)].map((m) => m[1]);
    } else if (arg.startsWith("(")) {
      columns = [...arg.matchAll(/"([a-z_][a-z0-9_]*)"/g)].map((m) => m[1]);
    } else continue;
    for (const column of columns) {
      const read = new RegExp(`\\[\\s*"${column}"\\s*\\]|\\.get\\(\\s*"${column}"`);
      if (read.test(code)) continue;
      issues.push(
        `${label}: scans "${column}" from the ledger (${name || "scan_table"}) but never reads it off a row - ` +
          "a column fetched and not read is a requirement dropped (a sum, a condition); " +
          `read it (row["${column}"]) where the rule that names it is computed, or stop scanning it`,
      );
    }
  }
  return issues;
}

// Direct execution (make check-backend-ledger): run the check and print results.
if (typeof process !== "undefined" && process.argv[1]?.endsWith("check-backend-ledger.ts")) {
  const issues = checkBackendLedgerSync();
  console.log("==> check-backend-ledger");
  if (issues.length === 0) {
    console.log("    PASS: every feed syncs its ledger through the stage, and every derived table is a derivation");
    process.exit(0);
  }
  for (const issue of issues) {
    console.log(`    FAIL: ${issue}`);
  }
  printRuleHint("check-backend-ledger");
  console.log(`    ${issues.length} issue(s) found`);
  process.exit(1);
}

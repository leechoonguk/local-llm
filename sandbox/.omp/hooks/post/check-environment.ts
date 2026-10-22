import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
import { buildSafeWarning, wrapWarning, resetSuppression } from "../lib/hook-safety-guard.ts";
import { runAstRules } from "../lib/ast-rules.ts";
import { guarded } from "../lib/hook-visibility.ts";
import { printRuleHint } from "../lib/hook-rule-hint.ts";
import { MUTATING_TOOLS } from "../lib/hook-mutating-tools.ts";
import { resolveProjectRoot } from "../lib/hook-project-root.ts";

/**
 * Check-Environment Post Hook
 *
 * After tool execution, validates the environment contract in
 * .omp/rules/environment.md:
 *   1. backend/.env (or .env.example) defines the required variables:
 *      ENV, DATABASE_URL, ADMIN_EMAIL, ITEMS_PER_USER, APP_NAME
 *   2. settings.py declares the matching fields
 *   3. Root ↔ backend shared variable sync: APP_NAME/ADMIN_EMAIL/ITEMS_PER_USER
 *      must match between root .env (docker-compose) and backend/.env
 *   4. AST rules (.omp/ast-grep/rules/environment/): no os.environ/os.getenv direct
 *      use, no hardcoded connection strings or service ports in backend code
 *
 * Note: the root .env.example also carries APP_NAME/ADMIN_EMAIL/ITEMS_PER_USER
 * — those are consumed by docker-compose.yml (backend service environment),
 * not by the backend app itself. The backend app reads backend/.env.
 *
 * This is a read-only check — it does NOT block tool calls.
 * Log issues for the user to address.
 */
// Adjust cwd to project root if running from backend/
const projectRoot = resolveProjectRoot();

/**
 * Read-only tools never change files — running the check after them wastes
 * context. Only run after tools that can modify the workspace.
 */

/** Required variables per environment.md. */
const REQUIRED_VARS = ["ENV", "DATABASE_URL", "ADMIN_EMAIL", "ITEMS_PER_USER", "APP_NAME"];

/**
 * Variables shared between the root .env (docker-compose) and backend/.env.
 * docker-compose.yml passes these from the root .env into the backend
 * container, so a value mismatch means Docker and local runs diverge.
 */
const SHARED_VARS = ["APP_NAME", "ADMIN_EMAIL", "ITEMS_PER_USER"];

/**
 * Keys whose value is a credential: the committed reference carries a
 * placeholder on purpose, so its value must **not** be required to match the
 * real file. Matched by name, not by a list, so a new credential is covered the
 * day it is added.
 */
const CREDENTIAL_KEY = /SECRET|PASSWORD|TOKEN/;

export default function checkBackendEnvironment(pi: ExtensionAPI): void {
  pi.on("tool_result", (event: { toolName?: string; content?: Array<{ type: string; text?: string }> }) => guarded("check-environment", event, () => {
    // Skip read-only tools — they cannot change env files.
    // hook-scope: global — 환경/설정 드리프트는 경로로 좁히면 놓친다
    if (event.toolName && !MUTATING_TOOLS.has(event.toolName)) return;

    const issues = checkBackendEnvironmentSync();
    if (issues.length === 0) {
      resetSuppression("check-environment"); // resolved — allow re-warning on new violations
      return;
    }
    const warning = buildSafeWarning(
      event.toolName,
      "check-environment",
      issues,
      "run make check-environment for details",
    );
    if (warning === null) return;
    console.error(warning);
    return { content: wrapWarning(warning, event.content, "check-environment") };
  }));
}

function checkBackendEnvironmentSync(): string[] {
  const issues: string[] = [];
  const backendDir = join(projectRoot, "backend");

  // --- 0. AST rule validation (ast-grep) ---
  // Structural checks for hardcoded env access that string matching cannot
  // express precisely:
  //   env-os-environ-direct.yml     — os.environ/os.getenv direct use forbidden
  //   env-hardcoded-connection.yml   — literal postgresql+asyncpg:// strings
  //   env-hardcoded-port.yml        — literal localhost service ports
  const astRulesDir = join(projectRoot, ".omp", "ast-grep", "rules", "environment");
  if (existsSync(astRulesDir)) {
    issues.push(...runAstRules(astRulesDir, [join(backendDir, "app")]));
  }

  // `settings.env` says where the code runs, never who may do what. Security
  // paths and migrations must decide from an explicit setting instead.
  const securityRules = join(projectRoot, ".omp", "ast-grep", "rules", "env-security");
  const securityPaths = [
    join(backendDir, "app", "core", "security.py"),
    join(backendDir, "app", "dependencies", "auth.py"),
    join(backendDir, "app", "routers", "auth.py"),
    join(backendDir, "alembic", "versions"),
  ].filter((path) => existsSync(path));
  if (existsSync(securityRules) && securityPaths.length > 0) {
    issues.push(...runAstRules(securityRules, securityPaths));
  }

  // --- 1. .env / .env.example required variables ---

  const envPath = join(backendDir, ".env");
  const envExamplePath = join(backendDir, ".env.example");
  const envContent = existsSync(envPath) ? readFileSync(envPath, "utf-8") : "";
  const envExampleContent = existsSync(envExamplePath) ? readFileSync(envExamplePath, "utf-8") : "";

  if (!existsSync(envPath) && !existsSync(envExamplePath)) {
    issues.push("backend/.env and backend/.env.example both missing");
  } else {
    const combined = `${envContent}\n${envExampleContent}`;
    for (const varName of REQUIRED_VARS) {
      if (!new RegExp(`^\\s*${varName}\\s*=`, "m").test(combined)) {
        issues.push(`missing required variable ${varName} in backend/.env (or .env.example)`);
      }
    }
  }

  // --- 2. Section comments + alignment (root .env style) ---
  // Both backend/.env and backend/.env.example must carry the root-style
  // section banner: a `# ===` header block plus `# --- <Section> ---`
  // markers grouping the variables, and every assignment must use the
  // aligned `KEY = value` form (space on both sides of `=`).
  for (const [label, content] of [
    ["backend/.env", envContent],
    ["backend/.env.example", envExampleContent],
  ] as const) {
    if (!content) continue;
    const hasBanner = /# ={3,}/.test(content);
    const hasSections = (content.match(/^# --- .+ ---$/gm) ?? []).length >= 2;
    if (!hasBanner) {
      issues.push(`${label} missing the "# ===..." header banner (root .env style)`);
    }
    if (!hasSections) {
      issues.push(`${label} missing "# --- <Section> ---" markers (need at least 2 sections, root .env style)`);
    }
    // Alignment: `KEY = value` — reject `KEY=value`, `KEY =value`, `KEY= value`.
    for (const m of content.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/gm)) {
      if (!/^\s*[A-Za-z_][A-Za-z0-9_]*\s=\s/m.test(m[0])) {
        issues.push(`${label}: '${m[1]}' must use aligned 'KEY = value' form (space on both sides of =)`);
      }
    }
  }

  // --- 3. settings.py declares the matching fields ---

  const settingsPath = join(backendDir, "app", "core", "settings.py");
  if (!existsSync(settingsPath)) {
    // premature-ok: 프로젝트 기반 파일의 부재는 작업 순서가 아니라 설정 결함이다 — 어느 단계에서든 참이다.
    issues.push("backend/app/core/settings.py not found");
    return issues;
  }
  const settingsContent = readFileSync(settingsPath, "utf-8");
  for (const varName of REQUIRED_VARS) {
    const field = varName.toLowerCase();
    if (!new RegExp(`\\b${field}\\s*:`).test(settingsContent)) {
      issues.push(`settings.py missing field "${field}" for required variable ${varName}`);
    }
  }

  // --- 4. Root ↔ backend shared variable sync ---
  // docker-compose.yml passes APP_NAME/ADMIN_EMAIL/ITEMS_PER_USER from the
  // root .env into the backend container. If the values differ from
  // backend/.env, Docker and local runs diverge silently.
  const rootEnvPath = join(projectRoot, ".env");
  const rootEnvExamplePath = join(projectRoot, ".env.example");
  const rootEnvContent = existsSync(rootEnvPath) ? readFileSync(rootEnvPath, "utf-8") : "";
  const rootEnvExampleContent = existsSync(rootEnvExamplePath) ? readFileSync(rootEnvExamplePath, "utf-8") : "";

  for (const varName of SHARED_VARS) {
    const rootVal = extractEnvValue(rootEnvContent, varName) ?? extractEnvValue(rootEnvExampleContent, varName);
    const backendVal = extractEnvValue(envContent, varName) ?? extractEnvValue(envExampleContent, varName);
    if (rootVal === null || backendVal === null) continue; // missing side handled by checks 1/3
    if (rootVal !== backendVal) {
      issues.push(
        `${varName} mismatch: root .env=${rootVal} vs backend/.env=${backendVal} — ` +
          "docker-compose passes the root value into the container; keep them in sync",
      );
    }
  }

  // Root ↔ backend common-key comment parity: the `ENV` value is intentionally
  // divergent (container vs local), but every key that appears in both files
  // must carry the same preceding comment so the intent is documented once.
  if (rootEnvContent && envContent) {
    const rootComments = new Map(extractEnvEntries(rootEnvContent).map((e) => [e.key, e.comment]));
    const backendComments = new Map(extractEnvEntries(envContent).map((e) => [e.key, e.comment]));
    for (const key of rootComments.keys()) {
      if (!backendComments.has(key)) continue;
      if (rootComments.get(key) !== backendComments.get(key)) {
        issues.push(
          `root .env and backend/.env comment for ${key} differs` +
            `: root="${rootComments.get(key) ?? "(none)"}" vs backend="${backendComments.get(key) ?? "(none)"}"` +
            " — keep the same comment line above each common variable",
        );
      }
    }
  }

  // Root ⊇ backend key invariant: every key in backend/.env must exist in root
  // .env. docker-compose passes root values into the container; a backend-only
  // key means the container silently runs on a settings.py default instead of the
  // configured value — local and Docker diverge. Root-only keys (infra vars like
  // POSTGRES_*, backend defaults like CORS_ORIGINS) are expected and not flagged.
  if (rootEnvContent && envContent) {
    const rootKeys = new Set(extractEnvKeys(rootEnvContent));
    for (const key of extractEnvKeys(envContent)) {
      if (!rootKeys.has(key)) {
        issues.push(
          `backend/.env key ${key} is absent from root .env — docker-compose cannot pass it to the container; add it to root .env/.env.example and wire it through docker-compose.yml`,
        );
      }
    }
  }

  // --- 5. .env ↔ .env.example pair sync (root + backend) ---
  // The rule (environment.md) requires the same keys and the same `# --- <Section> ---`
  // markers across `.env` and `.env.example` for every pair. A missing key in the
  // real file breaks runtime; a key absent from the example drifts the committed
  // reference. Drift is checked bidirectionally so neither side rots silently.
  issues.push(...checkEnvPairSync(rootEnvPath, rootEnvExamplePath, "root .env", "root .env.example"));
  issues.push(...checkEnvPairSync(envPath, envExamplePath, "backend/.env", "backend/.env.example"));

  // --- 6. docker-compose.yml env wiring ---
  // The backend container is configured by mapping the root .env as a file, not
  // by listing one key per line. A per-key list is a second declaration of the
  // settings schema and it drops whatever nobody remembered to add: SECRET_KEY
  // was missing, so the container crash-looped on a Pydantic "Field required"
  // while every other check passed. Other services keep explicit values — they
  // must not see the app's secrets — so their entries are still checked for
  // ${VAR} indirection.
  const composePath = join(projectRoot, "docker-compose.yml");
  if (existsSync(composePath)) {
    const compose = readFileSync(composePath, "utf-8");
    const rootEnvAll = `${rootEnvContent}\n${rootEnvExampleContent}`;
    // backend 도 키별 \${VAR} 매핑을 유지한다(포트를 compose 에 고정한다).
    issues.push(...checkComposeIndirection(compose, rootEnvAll));
  }

  // --- 7. Shared variable order + comments sync ---
  // APP_NAME/ADMIN_EMAIL/ITEMS_PER_USER (plus ENV/DATABASE_URL which exist
  // in both files) must appear in the same relative order and carry the
  // same comment line in root .env and backend/.env. A reorder or a
  // comment drift between the two files makes them hard to diff.
  const sharedOrder = ["ENV", "DATABASE_URL", "APP_NAME", "ADMIN_EMAIL", "ITEMS_PER_USER"];
  const rootEntries = extractEnvEntries(rootEnvContent).filter((e) => sharedOrder.includes(e.key));
  const backendEntries = extractEnvEntries(envContent).filter((e) => sharedOrder.includes(e.key));
  const minLen = Math.min(rootEntries.length, backendEntries.length);
  for (let i = 0; i < minLen; i++) {
    const r = rootEntries[i];
    const b = backendEntries[i];
    if (r.key !== b.key) {
      issues.push(
        `shared var order mismatch at position ${i + 1}: root has ${r.key}, backend has ${b.key} — ` +
          "keep shared variables in the same order (ENV, DATABASE_URL, APP_NAME, ADMIN_EMAIL, ITEMS_PER_USER)",
      );
      break;
    }
    if (r.comment !== b.comment) {
      issues.push(
        `shared var '${r.key}' comment mismatch: root="${r.comment}" vs backend="${b.comment}" — use identical comments`,
      );
    }
  }

  // --- 8. The QA stack's env file is held to the same contract ---
  issues.push(...checkQaEnvFile(rootEnvContent, rootEnvExampleContent));

  // --- 9. Repeated host ports agree with the root port block ---
  issues.push(...checkHostPortRepeats(rootEnvContent, rootEnvExampleContent, envContent, envExampleContent));

  return issues;
}

/**
 * `.env.qa` is a second copy of the root contract, and nothing was reading it.
 *
 * The QA stack runs the same compose file under another project name, so its env
 * file decides two things no test covers: whether the container starts at all,
 * and whether it starts *next to* development instead of on top of it.
 *
 * - **Same keys as the root `.env`.** Compose appends `env_file` lists, so a key
 *   the QA file omits keeps the development value silently - the QA backend
 *   would talk to the QA database and hold a development secret. The reverse
 *   (an extra key) is a setting nobody else has.
 * - **Every published port differs.** Two stacks that publish the same host port
 *   cannot both run; the second fails at `docker compose up` with a bind error,
 *   which reads like a Docker problem and is a configuration one.
 *
 * The local file is git-ignored like `.env`, so the checked one is whichever
 * exists: `.env.qa` on a machine that runs the stack, `.env.qa.example` in a
 * fresh checkout. Neither present - no QA stack here - reports nothing.
 */
function checkQaEnvFile(rootEnvContent: string, rootEnvExampleContent: string): string[] {
  const issues: string[] = [];
  const qaPath = join(projectRoot, ".env.qa");
  const qaExamplePath = join(projectRoot, ".env.qa.example");
  const path = existsSync(qaPath) ? qaPath : qaExamplePath;
  if (!existsSync(path)) return issues;
  const label = path.endsWith(".example") ? ".env.qa.example" : ".env.qa";
  const qaContent = readFileSync(path, "utf-8");
  const reference = rootEnvContent || rootEnvExampleContent;
  if (!reference) return issues;

  const referenceKeys = new Set(extractEnvKeys(reference));
  const qaKeys = new Set(extractEnvKeys(qaContent));
  for (const key of referenceKeys) {
    if (qaKeys.has(key)) continue;
    issues.push(
      `${label}: missing ${key} - compose appends env_file lists, so a key the QA file ` +
        "omits keeps the development value and the two stacks share it",
    );
  }
  for (const key of qaKeys) {
    if (referenceKeys.has(key)) continue;
    issues.push(`${label}: declares ${key}, which the root .env does not - the two carry one key set`);
  }

  for (const key of referenceKeys) {
    if (!key.endsWith("_PORT") || !qaKeys.has(key)) continue;
    const rootValue = extractEnvValue(reference, key);
    const qaValue = extractEnvValue(qaContent, key);
    if (rootValue === null || qaValue === null || rootValue !== qaValue) continue;
    issues.push(
      `${label}: ${key} is ${qaValue}, the same host port the development stack publishes - ` +
        "the second stack to start fails to bind, so QA and development each own their ports",
    );
  }

  // The project name is what separates the two stacks' volumes, and an env var
  // outranks a compose file's `name:` - so stating it here is what survives a run
  // that forgets the overlay. Equal names would put QA on the development
  // database while every port still looked separate.
  const rootProject = extractEnvValue(reference, "COMPOSE_PROJECT_NAME");
  const qaProject = extractEnvValue(qaContent, "COMPOSE_PROJECT_NAME");
  if (qaProject === null) {
    issues.push(
      `${label}: missing COMPOSE_PROJECT_NAME - compose would fall back to the compose ` +
        "file's name, so a run without the QA overlay attaches the development volumes",
    );
  } else if (rootProject !== null && rootProject === qaProject) {
    issues.push(
      `${label}: COMPOSE_PROJECT_NAME is ${qaProject}, the development project - the two ` +
        "stacks would share every volume, which is one database wearing two names",
    );
  }

  if (!/^#\s*={5,}/m.test(qaContent)) {
    issues.push(`${label} missing the "# ===..." header banner (root .env style)`);
  }
  if ((qaContent.match(/^#\s*---\s*.+?\s*---/gm) ?? []).length < 2) {
    issues.push(`${label} missing "# --- <Section> ---" markers (need at least 2 sections, root .env style)`);
  }
  for (const m of qaContent.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/gm)) {
    if (/^\s*[A-Za-z_][A-Za-z0-9_]*\s=\s/m.test(m[0])) continue;
    issues.push(`${label}: '${m[1]}' must use aligned 'KEY = value' form (space on both sides of =)`);
  }

  // The QA stack is published on every interface and lists a public address in
  // ALLOWED_HOSTS, so its signing key is a real secret. The template's value is
  // what every clone starts from, which makes it the one key an outsider can
  // read - a token signed with it opens QA to anyone. Only the real file is
  // held to this; the example is supposed to carry the placeholder.
  if (!path.endsWith(".example") && existsSync(qaExamplePath)) {
    const qaSecret = extractEnvValue(qaContent, "SECRET_KEY");
    const exampleSecret = extractEnvValue(readFileSync(qaExamplePath, "utf-8"), "SECRET_KEY");
    if (qaSecret !== null && (qaSecret === exampleSecret || /change-me/i.test(qaSecret) || qaSecret.length < 32)) {
      issues.push(
        `${label}: SECRET_KEY is the template's placeholder (or under 32 bytes) - QA is reachable ` +
          "from outside and a token signed with a public key is a forged session; generate one " +
          "(e.g. openssl rand -base64 48) and keep it out of git",
      );
    }
  }
  return issues;
}

/** Parses `KEY = value` lines with their preceding comment (`# ...`). */
function extractEnvEntries(content: string): Array<{ key: string; comment: string; value: string }> {
  const entries: Array<{ key: string; comment: string; value: string }> = [];
  let pendingComment = "";
  for (const line of content.split(/\r?\n/)) {
    const comment = line.match(/^\s*#\s+(.+)$/);
    if (comment && !/^#{3,}/.test(line.trim()) && !/^# --- /.test(line.trim())) {
      pendingComment = comment[1].trim();
      continue;
    }
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (m) {
      entries.push({ key: m[1], comment: pendingComment, value: m[2].trim() });
      pendingComment = "";
    }
  }
  return entries;
}
/** Extracts the value of `VAR=...` from env file content, or null when absent. */
function extractEnvValue(content: string, varName: string): string | null {
  const m = content.match(new RegExp(`^\\s*${varName}\\s*=\\s*(.+)$`, "m"));
  return m ? m[1].trim() : null;
}

/** Extracts all variable names (`VAR=...`) from env file content. */
function extractEnvKeys(content: string): string[] {
  const keys: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m) keys.push(m[1]);
  }
  return keys;
}

/**
 * Checks that an `.env`/`.env.example` pair exposes the same keys, the same
 * `# --- <Section> ---` markers, and the same per-variable preceding comment.
 * Skipped when either side is missing. Both directions are checked: a
 * key/section/comment present on one side but not the other is flagged so
 * neither the runtime file nor the committed reference rots silently.
 */
function checkEnvPairSync(
  envPath: string,
  examplePath: string,
  envLabel: string,
  exampleLabel: string,
): string[] {
  const issues: string[] = [];
  if (!existsSync(envPath) || !existsSync(examplePath)) return issues;
  const envContent = readFileSync(envPath, "utf-8");
  const exampleContent = readFileSync(examplePath, "utf-8");
  const envKeys = new Set(extractEnvKeys(envContent));
  const exampleKeys = new Set(extractEnvKeys(exampleContent));
  for (const key of exampleKeys) {
    if (!envKeys.has(key)) {
      issues.push(`${envLabel} missing key ${key} — present in ${exampleLabel}`);
    }
  }
  for (const key of envKeys) {
    if (!exampleKeys.has(key)) {
      issues.push(`${exampleLabel} missing key ${key} — present in ${envLabel} (reference file out of date)`);
    }
  }
  const sectionRe = /^# --- (.+) ---$/gm;
  const envSections = [...envContent.matchAll(sectionRe)].map((m) => m[1]);
  const exampleSections = [...exampleContent.matchAll(sectionRe)].map((m) => m[1]);
  const maxSections = Math.max(envSections.length, exampleSections.length);
  for (let i = 0; i < maxSections; i++) {
    if (envSections[i] !== exampleSections[i]) {
      issues.push(
        `${envLabel} and ${exampleLabel} section markers differ at position ${i + 1}` +
          `: ${envLabel}="${envSections[i] ?? "(none)"}" vs ${exampleLabel}="${exampleSections[i] ?? "(none)"}"` +
          " — keep the same # --- <Section> --- markers in the same order",
      );
      break;
    }
  }
  // Per-variable preceding comment parity — a comment drift between the real
  // file and the reference makes the pair hard to diff and hides intent.
  const envComments = new Map(extractEnvEntries(envContent).map((e) => [e.key, e.comment]));
  const exampleComments = new Map(extractEnvEntries(exampleContent).map((e) => [e.key, e.comment]));
  for (const key of new Set([...envComments.keys(), ...exampleComments.keys()])) {
    if (envComments.get(key) !== exampleComments.get(key)) {
      issues.push(
        `${envLabel} and ${exampleLabel} comment for ${key} differs` +
          `: ${envLabel}="${envComments.get(key) ?? "(none)"}" vs ${exampleLabel}="${exampleComments.get(key) ?? "(none)"}"` +
          " — keep the same comment line above each shared variable",
      );
    }
  }
  // Value parity — the reference is a copy of the real file, not a variant of
  // it. Measured gap this closes: `ALLOWED_HOSTS` gained a host in
  // `backend/.env` while `.env.example` kept the old list, and every other
  // check passed because keys, sections and comments were untouched. When an
  // environment genuinely needs different values, it gets its own file
  // (`.env.local` / `.env.dev`), not a silent divergence inside one pair.
  const envValues = new Map(extractEnvEntries(envContent).map((e) => [e.key, e.value]));
  const exampleValues = new Map(extractEnvEntries(exampleContent).map((e) => [e.key, e.value]));
  for (const [key, value] of envValues) {
    if (CREDENTIAL_KEY.test(key)) continue;
    const reference = exampleValues.get(key);
    if (reference === undefined || reference === value) continue;
    issues.push(
      `${envLabel} and ${exampleLabel} value for ${key} differs: "${value}" vs "${reference}" — ` +
        "the pair must carry the same value (credentials excepted); split environments into " +
        "their own env file instead of diverging one pair",
    );
  }
  return issues;
}

/**
 * The root `.env` port block is the one source of the host ports, but a few
 * files cannot read it and repeat the value: the backend's local DSNs, the CORS
 * allowlist and the editor's browser launch entry. A checkout moved to another
 * port block (a clone run next to the original) that misses one of them talks
 * to the other stack's database or is refused by its own CORS - and nothing
 * else notices, because each file is valid on its own.
 *
 * Each `.env` is compared with the root `.env`, each `.env.example` with the
 * root `.env.example`, so a fresh checkout (examples only) is checked too.
 * `api/.env(.example)` `API_ORIGIN` is `check-backend-api-http`'s.
 */
function checkHostPortRepeats(
  rootEnv: string,
  rootExample: string,
  backendEnv: string,
  backendExample: string,
): string[] {
  const issues: string[] = [];
  const localPort = (value: string | null): string | null =>
    value === null ? null : (/(?:localhost|127\.0\.0\.1):(\d+)/.exec(value)?.[1] ?? null);
  for (const [rootLabel, root, label, backend] of [
    ["root .env", rootEnv, "backend/.env", backendEnv],
    ["root .env.example", rootExample, "backend/.env.example", backendExample],
  ] as const) {
    if (!root) continue;
    for (const [key, portKey] of [["DATABASE_URL", "POSTGRES_PORT"], ["REDIS_URL", "REDIS_PORT"]] as const) {
      const want = extractEnvValue(root, portKey);
      const have = backend ? localPort(extractEnvValue(backend, key)) : null;
      if (want !== null && have !== null && have !== want) {
        issues.push(
          `${label}: ${key} points at localhost:${have}, but ${rootLabel} publishes ${portKey} = ${want} - ` +
            "local runs would reach another stack's service; use the root port block's value",
        );
      }
    }
    const frontendPort = extractEnvValue(root, "FRONTEND_PORT");
    const cors = extractEnvValue(root, "CORS_ORIGINS") ?? "";
    const corsPorts = [...cors.matchAll(/localhost:(\d+)/g)].map((m) => m[1]);
    if (frontendPort !== null && corsPorts.length > 0 && !corsPorts.includes(frontendPort)) {
      issues.push(
        `${rootLabel}: CORS_ORIGINS allows localhost:${corsPorts.join("/")} but FRONTEND_PORT = ${frontendPort} - ` +
          "the browser on this stack's frontend would be refused; list localhost:<FRONTEND_PORT>",
      );
    }
  }
  const launchPath = join(projectRoot, ".vscode", "launch.json");
  const frontendPort = extractEnvValue(rootEnv || rootExample, "FRONTEND_PORT");
  if (frontendPort !== null && existsSync(launchPath)) {
    for (const m of readFileSync(launchPath, "utf-8").matchAll(/localhost:(\d+)/g)) {
      if (m[1] !== frontendPort) {
        issues.push(
          `.vscode/launch.json: opens localhost:${m[1]}, but FRONTEND_PORT = ${frontendPort} - ` +
            "the debugger would attach to another stack's frontend",
        );
      }
    }
  }
  return issues;
}

/**
 * Every value another service declares must be a `${VAR}` reference resolved
 * from the root `.env`. These services keep explicit values on purpose — a
 * database must not receive the app's signing key — so the indirection rule is
 * what keeps configuration out of the compose file.
 */
function checkComposeIndirection(compose: string, rootEnvAll: string): string[] {
  const issues: string[] = [];
  for (const service of compose.matchAll(/\n  (\w[\w-]*):\n((?:(?:    .*)?\n)*)/g)) {
    const [, name, block] = service;
    const envBlock = /^\s+environment:\n((?:\s+[A-Z_]+:.*\n)+)/m.exec(block);
    if (envBlock === null) continue;
    for (const entry of envBlock[1].matchAll(/^\s*([A-Z_]+):\s*(.+)$/gm)) {
      const [, varName, rawValue] = entry;
      const value = rawValue.trim();
      const references = [...value.matchAll(/\$\{([^}:]+)(?::-[^}]*)?\}/g)].map((m) => m[1]);
      if (references.length === 0) {
        // A literal is configuration in the wrong file — unless it is a
        // container-local binding (`PHOENIX_HOST: "0.0.0.0"`) that no
        // deployment ever changes.
        if (!/^["']?(?:0\.0\.0\.0|localhost)["']?$/.test(value)) {
          issues.push(
            `docker-compose.yml: ${name}.${varName} is hardcoded ("${value}") — ` +
              "use ${VAR} resolved from root .env",
          );
        }
        continue;
      }
      for (const reference of references) {
        if (!new RegExp(`^\\s*${reference}\\s*=`, "m").test(rootEnvAll)) {
          issues.push(
            `docker-compose.yml: ${name}.${varName} references \${${reference}} but ` +
              "root .env (or .env.example) does not define it",
          );
        }
      }
    }
  }
  return issues;
}

// Direct execution (make check-environment): run the check and print results.
if (typeof process !== "undefined" && process.argv[1]?.endsWith("check-environment.ts")) {
  const issues = checkBackendEnvironmentSync();
  console.log("==> check-environment");
  if (issues.length === 0) {
    console.log("    PASS: backend environment contract valid");
    process.exit(0);
  }
  for (const issue of issues) {
    console.log(`    FAIL: ${issue}`);
  }
  printRuleHint("check-environment");
  console.log(`    ${issues.length} issue(s) found`);
  process.exit(1);
}

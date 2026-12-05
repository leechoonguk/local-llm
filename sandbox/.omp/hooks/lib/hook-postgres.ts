// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readdirSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
// @ts-expect-error — Node builtin, not project-compiled
import { spawnSync } from "node:child_process";
import { resolveProjectRoot } from "./hook-project-root.ts";

/**
 * The harness's one way into the application database.
 *
 * One `psql -tAc` through the postgres container: no local client, no second
 * copy of the credentials, and compose's project scoping kept — a bare
 * `docker exec postgres` reaches whichever container in any project answers to
 * that name. `check-tooling` enforces the singularity, because two modules
 * spawning psql are two places to keep the container path and the credentials
 * correct in.
 *
 * Throws `DatabaseUnavailable` when the database cannot be reached, so a caller
 * says *why* it compared nothing instead of reporting a pass it never earned.
 * That class is the one database failure a check may call dormancy
 * (.omp/maintainer/omp-hooks.md, Dormant Checks); a caller catches it alone and lets any other
 * error - a row that does not parse - fail the check.
 */

const projectRoot = resolveProjectRoot();

/** Where the migrations live - the head a database at `make migrate` has applied. */
const VERSIONS_DIR = join(projectRoot, "backend", "alembic", "versions");

/** Long enough for a container round trip, short enough not to stall a gate. */
const PSQL_TIMEOUT_MS = 30_000;

// ============================================================
// Classes
// ============================================================

/** This environment has no database to ask - a clean clone, or the stack down. */
export class DatabaseUnavailable extends Error {}

// ============================================================
// Functions
// ============================================================

/** The rows of a one-line query, blank lines dropped. */
export function queryDatabase(sql: string, timeoutMs: number = PSQL_TIMEOUT_MS): string[] {
  const env = readEnv(join(projectRoot, ".env"));
  const user = env.get("POSTGRES_USER");
  const database = env.get("POSTGRES_DB");
  if (user === undefined || database === undefined) {
    throw new DatabaseUnavailable("POSTGRES_USER / POSTGRES_DB missing from .env — cannot query the database");
  }
  const result = spawnSync(
    "docker",
    ["compose", "exec", "-T", "postgres", "psql", "-U", user, "-d", database, "-tAc", sql],
    { cwd: projectRoot, encoding: "utf-8", timeout: timeoutMs },
  );
  if (result.status !== 0) {
    const reason = String(result.stderr ?? "").trim().split("\n")[0];
    throw new DatabaseUnavailable(
      `postgres unreachable (${reason || "docker compose exec failed"}) — start it with make infra-up`,
    );
  }
  return String(result.stdout)
    .split("\n")
    .map((line: string) => line.trim())
    .filter((line: string) => line !== "");
}

/** The newest revision on disk — what a database at head has applied; `""` with none. */
export function headRevision(): string {
  if (!existsSync(VERSIONS_DIR)) return "";
  const numbers = readdirSync(VERSIONS_DIR)
    .map((file: string) => /^(\d+)_.*\.py$/.exec(file)?.[1])
    .filter((value: string | undefined): value is string => value !== undefined)
    .map(Number);
  return numbers.length === 0 ? "" : String(Math.max(...numbers));
}

/** The `.env` pairs, as docker compose reads them. */
function readEnv(path: string): Map<string, string> {
  const env = new Map<string, string>();
  if (!existsSync(path)) return env;
  for (const line of readFileSync(path, "utf-8").split("\n")) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match === null) continue;
    env.set(match[1], match[2].replace(/^["']|["']$/g, ""));
  }
  return env;
}

import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { touchesPath } from "../lib/hook-scope.ts";
// @ts-expect-error — Node builtin, not project-compiled
import { spawnSync } from "node:child_process";
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
import { checkOrmDbSync, lastSkipReason } from "../lib/backend-orm-sync.ts";
import { checkMigrationPolicy } from "../lib/backend-migration-policy.ts";
import { dormant, passLine } from "../lib/hook-dormancy.ts";
import { buildSafeWarning, resetSuppression, wrapWarning } from "../lib/hook-safety-guard.ts";
import { guarded } from "../lib/hook-visibility.ts";
import { printRuleHint } from "../lib/hook-rule-hint.ts";
import { MUTATING_TOOLS } from "../lib/hook-mutating-tools.ts";
import { hostEnv, resolveProjectRoot } from "../lib/hook-project-root.ts";

/**
 * Check-Backend-Migrations Post Hook
 *
 * Validates backend-migrations.md: ORM ↔ DB sync via `alembic check` plus
 * one-table unpushed revisions and immutability of upstream migrations.
 *
 *   - lib: checkOrmDbSync
 *
 * This is a read-only check — it does NOT block tool calls.
 */

export default function checkBackendMigrations(pi: ExtensionAPI): void {
  pi.on("tool_result", (event: {
    toolName?: string;
    input?: Record<string, unknown>;
    content?: Array<{ type: string; text?: string }>;
  }) => guarded("check-backend-migrations", event, () => {
    if (event.toolName && !MUTATING_TOOLS.has(event.toolName)) return;
    if (!touchesPath(event, ["backend/"])) return;
    if (isMigrationCommand(event.input)) {
      resetSuppression("check-backend-migrations");
      return;
    }

    const issues = checkBackendMigrationsSync();
    if (issues.length === 0) {
      resetSuppression("check-backend-migrations");
      return;
    }
    const warning = buildSafeWarning(
      event.toolName,
      "check-backend-migrations",
      issues,
      "run make check-backend-migrations for details",
    );
    if (warning === null) return;
    console.error(warning);
    return { content: wrapWarning(warning, event.content, "check-backend-migrations") };
  }));
}

function isMigrationCommand(input: Record<string, unknown> | undefined): boolean {
  const command = String(input?.command ?? "");
  return /\bmake(?:\s+-C\s+\S+)?\s+(?:migrate(?:-gen)?|downgrade)\b/.test(command);
}

function checkBackendMigrationsSync(): string[] {
  return [...checkOrmDbSync(), ...checkMigrationPolicy()];
}

// 리비전 사슬이 빈 DB 에서 서는지 — `alembic check` 는 지금 DB 와 모델만 비교해서, 이미 적용된 기준 리비전에 테이블을 덧붙이고
// 새 리비전으로 같은 테이블을 또 만든 세션(r7)이 초록이었다. 빈 DB 에서는 DuplicateTable 로 서지 않는다. 그래서 리비전 파일이
// HEAD 와 다를 때만(새 파일·바뀐 파일) 임시 DB 에 처음부터 올려 본다(~1초). 커밋된 리비전을 고치거나 지운 것은 따로 말한다 —
// 그 파일로 이미 만든 DB 들은 바뀐 내용을 다시 돌지 않는다.
const REPLAY = [
  "import asyncio, os, subprocess, sys, uuid",
  "import asyncpg",
  "from sqlalchemy.engine import make_url",
  "from app.core.settings import settings",
  "url = make_url(settings.database_url)",
  "name = f'{url.database}_replay_{uuid.uuid4().hex[:8]}'",
  "async def admin(sql):",
  "    c = await asyncpg.connect(user=url.username, password=url.password, host=url.host, port=url.port, database=url.database)",
  "    try:",
  "        await c.execute(sql)",
  "    finally:",
  "        await c.close()",
  "asyncio.run(admin(f'CREATE DATABASE \"{name}\"'))",
  "code = 1",
  "try:",
  "    env = dict(os.environ, DATABASE_URL=url.set(database=name).render_as_string(hide_password=False))",
  "    r = subprocess.run(['.venv/bin/alembic', 'upgrade', 'head'], env=env, capture_output=True, text=True)",
  "    sys.stdout.write((r.stdout + r.stderr)[-4000:])",
  "    code = r.returncode",
  "finally:",
  "    asyncio.run(admin(f'DROP DATABASE IF EXISTS \"{name}\" WITH (FORCE)'))",
  "sys.exit(code)",
].join("\n");

const UNREACHABLE = /gaierror|Connection refused|could not connect|password authentication|ConnectionRefusedError|timeout/i;
export let chainSkipReason: string | null = null;

export function checkRevisionChain(root: string = resolveProjectRoot()): string[] {
  const versions = "backend/alembic/versions";
  const git = (args: string[]) => {
    const r = spawnSync("git", args, { cwd: root, encoding: "utf-8" });
    return r.status === 0 ? String(r.stdout).split("\n").filter((l: string) => l.endsWith(".py")) : null;
  };
  chainSkipReason = null;
  const changed = git(["diff", "--name-only", "--relative", "HEAD", "--", versions]);
  const added = git(["ls-files", "--others", "--exclude-standard", "--", versions]);
  if (changed === null || added === null) return [];
  const issues = changed.map((f: string) =>
    `${f}: this revision is committed at HEAD and was changed or deleted here — every database already built from it ` +
      "never replays the change. Undo the edit and put the change in a new revision " +
      "(`make -C backend migrate-gen m=\"…\"`); if your database applied the edited file, `make db-init` (root) rebuilds it");
  const python = join(root, "backend", ".venv", "bin", "python");
  if ((changed.length || added.length) && existsSync(python)) {
    const r = spawnSync(python, ["-c", REPLAY], { cwd: join(root, "backend"), encoding: "utf-8", env: { ...hostEnv(root), PYTHONPATH: "." } });
    if (r.status !== 0) {
      const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.split("\n").filter((l: string) => l.trim());
      const cause = [...out].reverse().find((l: string) => /Error|error:|FAILED/.test(l)) ?? out.at(-1) ?? "";
      const at = [...out].reverse().find((l: string) => /Running upgrade/.test(l)) ?? "";
      // 서버에 닿지 못한 것은 사슬의 결함이 아니다 — 비교하지 못한 것으로 남긴다(잠듦). 사슬이 한 단계라도 돈 뒤의 오류는 사슬 탓이다.
      if (!at && UNREACHABLE.test(cause)) {
        chainSkipReason = `the revision chain was not replayed: the database is unreachable (${cause.trim().slice(0, 90)})`;
        return issues;
      }
      issues.push(`the revision chain does not build on an empty database (\`alembic upgrade head\` on a fresh copy): ` +
        `${cause.trim().slice(0, 300)}${at ? ` — last step: ${at.replace(/^.*Running upgrade/, "upgrade").trim()}` : ""}. ` +
        "A fresh clone starts from empty: each table, constraint and seed must be created by exactly one revision, in order");
    }
  }
  return issues;
}

// Direct execution (make check-backend-migrations): run the check and print results.
if (typeof process !== "undefined" && process.argv[1]?.endsWith("check-backend-migrations.ts")) {
  const issues = [...checkBackendMigrationsSync(), ...checkRevisionChain()];
  console.log("==> check-backend-migrations");
  if (issues.length === 0) {
    // A pass is a claim about a comparison. When `alembic check` could not run,
    // say which comparison is missing — a green line here once hid a real added
    // column because DATABASE_URL pointed at an unresolvable host.
    if (lastSkipReason !== null) dormant("check-backend-migrations", lastSkipReason);
    if (chainSkipReason !== null) dormant("check-backend-migrations", chainSkipReason);
    console.log(passLine("check-backend-migrations", "ORM/DB in sync"));
    process.exit(0);
  }
  for (const issue of issues) {
    console.log(`    FAIL: ${issue}`);
  }
  printRuleHint("check-backend-migrations");
  console.log(`    ${issues.length} issue(s) found`);
  process.exit(1);
}

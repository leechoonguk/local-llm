/**
 * check-omp-fork — 벤치 러너가 쓰는 omp 가 oh-my-pi 포크의 검증된 릴리스인지.
 *
 * 규칙: .claude/rules/omp-fork.md
 *  레포 쪽(항상):
 *  - omp/fork.env 가 OMP_BIN·OMP_FORK_DIR 를 적는다
 *  - 러너는 OMP_BIN 을 lib/omp-fork.ts 로만 정한다(process.env.OMP_BIN 직접 읽기 금지)
 *  라이브 쪽(OMP_FORK_DIR 가 없는 호스트는 skip):
 *  - OMP_BIN 이 실행 가능하고 실경로 옆에 출처 omp.rev 가 있으며 dirty=0
 *  - 출처의 앱 이름(app=)이 omp 가 아니다 — 포크 빌드는 자기 이름(배너·프로세스 제목)으로 설치판과 갈리고 셀프 업데이트를 거부한다
 *  - 출처의 packages/ 트리 해시 == 포크 HEAD 의 packages/ — 커밋했는데 릴리스하지 않은 패치가 셀에서 빠지는 것을 막는다
 *  - 피험자 트리 .omp/config.yml 이 쓰는 포크 키(포크 Makefile FORK_KEYS)는 설치 채널이 있어야 의미가 있다 — 위 둘이 그 보장이다
 */
import { execFileSync } from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import { join } from "node:path";
import { type Check, type Issue, isMain, read, runCli } from "./lib/harness.ts";
import { FORK_ENV, readForkEnv, readOmpRev } from "./lib/omp-fork.ts";
import { sandboxRel } from "./lib/sandbox.ts";

export const notes: string[] = [];
const RUNNER = ".claude/skills/llm-bench/runner.ts";

export function run(root: string): Issue[] {
  notes.length = 0;
  const issues: Issue[] = [];
  const env = readForkEnv(root);
  if (!existsSync(join(root, FORK_ENV))) return [`${FORK_ENV} 가 없다 — 러너의 omp 단일 진실`];
  for (const k of ["OMP_BIN", "OMP_FORK_DIR"]) if (!env[k]) issues.push(`${FORK_ENV}: ${k}= 가 없다`);
  const runner = read(root, RUNNER) ?? "";
  if (/process\.env\.OMP_BIN/.test(runner)) issues.push(`${RUNNER}: OMP_BIN 을 env 에서 직접 읽는다 — lib/omp-fork.ts resolveOmpBin 으로(${FORK_ENV} 가 기본값)`);
  if (!runner.includes("resolveOmpBin")) issues.push(`${RUNNER}: resolveOmpBin 을 쓰지 않는다 — 셀의 omp 가 ${FORK_ENV} 를 따르지 않는다`);
  if (issues.length) return issues;

  const fork = env.OMP_FORK_DIR, bin = env.OMP_BIN;
  if (!existsSync(join(fork, "Makefile"))) { notes.push(`포크 ${fork} 없음 — 라이브 항목 건너뜀`); return issues; }
  const release = `make -C ${fork} release`;
  try { accessSync(bin, constants.X_OK); } catch { return [`${bin} 가 없거나 실행할 수 없다 — ${release}`]; }
  const rev = readOmpRev(bin);
  if (!rev) return [`${bin}: 출처(omp.rev)가 없다 — 포크 설치 채널이 아니다. ${release}`];
  if (!rev.app || rev.app === "omp") issues.push(`${bin}: 앱 이름이 없는 빌드다(app=${rev.app ?? "없음"}) — 설치판 omp 와 구분되지 않고 \`update\` 가 upstream 으로 덮는다. ${release}`);
  if (rev.dirty !== "0") issues.push(`${bin}: 커밋하지 않은 변경으로 빌드된 릴리스다(dirty=${rev.dirty}) — 커밋 후 ${release}`);
  try {
    const head = execFileSync("git", ["-C", fork, "rev-parse", "HEAD:packages"], { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim();
    if (rev.packages !== head) {
      const br = execFileSync("git", ["-C", fork, "rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim();
      issues.push(`${bin}: 설치된 릴리스(${rev.base}@${rev.head?.slice(0, 10)})가 포크 ${br} HEAD 의 packages/ 와 다르다 — 릴리스하지 않은 패치가 셀에서 빠진다. ${release}`);
    }
  } catch { notes.push(`git -C ${fork} 실패 — HEAD 대조 건너뜀`); }

  const keys = (read(fork, "Makefile") ?? "").match(/^FORK_KEYS\s*:=\s*(.+)$/m)?.[1].trim().split(/\s+/) ?? [];
  const cfg = read(root, sandboxRel(".omp/config.yml")) ?? "";
  const used = keys.filter((k) => { const [a, b] = k.split("."); return new RegExp(`^${a}:\\s*\\n(?:[ \\t]+.*\\n)*?[ \\t]+${b}:`, "m").test(cfg); });
  notes.push(`${bin} = ${rev.app}/${rev.version} (${rev.base}@${rev.head?.slice(0, 10)}), 피험자 설정의 포크 키 ${used.length}/${keys.length}`);
  return issues;
}

export const check: Check = { name: "check-omp-fork", run, notes: () => notes };
if (isMain(import.meta.url)) runCli(check);

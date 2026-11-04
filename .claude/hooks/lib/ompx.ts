/**
 * ompx.ts — 벤치 러너가 쓰는 omp 실행 파일의 단일 진실(`omp/ompx.env`)을 읽는다.
 *
 * 러너는 oh-my-pi 포크를 소스로 빌드한 설치본(`ompx`, 출처 `ompx.rev`)으로 셀을 돌린다.
 * 셸 PATH 의 설치판 omp(upstream)와 섞이면 같은 하네스 설정(포크 전용 키)이 조용히 무시된다 — 그래서
 * 경로를 여기 한 곳에서 정하고, 행에는 바이너리 출처(rev)를 남긴다.
 *
 *  - 우선순위: env `OMP_BIN` > `omp/ompx.env` 의 `OMP_BIN`. `~/` 는 홈으로 편다.
 *  - 출처: 바이너리 실경로 옆 `<실경로>.rev`(포크 `make build` 가 쓰는 key=value). 없으면 null(upstream 설치판 등).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const OMPX_ENV = "omp/ompx.env";

/**
 * 셀 프로세스를 찾는 `pgrep -f` 패턴. 셀의 argv[0] 은 OMP_BIN 그대로(경로면 경로, 포크는 `…/ompx`)라
 * 이름이 omp 로 시작하는 `-p` 실행을 본다. 줄 앞에 앵커한다 — "omp -p" 문자열을 담은 래퍼 셸은 셀이 아니다.
 */
export const CELL_PGREP = "^([^ ]*/)?omp[^ ]* -p ";

/**
 * 피험자 트리에서 도는 셀의 pid — `CELL_PGREP` 에 걸리고 작업 디렉터리가 `sandboxAbs` 안인 것만.
 * 가드가 지키는 것은 트리 하나다: 다른 레포에서 도는 `omp -p` 를 셀로 쳐서 판 하나를 3시간 반 세운 적이 있다
 * (2026-11-04). 작업 디렉터리를 못 읽은 프로세스는 셀로 친다 — 원복이 산출물을 쓸어가는 쪽이 더 비싸다.
 */
export function liveCellPids(sandboxAbs: string): string[] {
  const found = spawnSync("pgrep", ["-f", CELL_PGREP], { encoding: "utf-8" });
  if (found.error || found.status !== 0) return [];
  const root = sandboxAbs.replace(/\/+$/, "");
  return found.stdout.split("\n").map((p) => p.trim()).filter(Boolean).filter((pid) => {
    const cwd = spawnSync("lsof", ["-a", "-p", pid, "-d", "cwd", "-Fn"], { encoding: "utf-8" });
    const path = (cwd.stdout ?? "").split("\n").find((l) => l.startsWith("n"))?.slice(1);
    return !path || path === root || path.startsWith(`${root}/`);
  });
}

const expand = (p: string) => p.replace(/^~(?=\/|$)/, homedir());

/** `omp/ompx.env` 의 KEY=VALUE(주석·빈 줄 무시, `~` 확장). 파일이 없으면 빈 객체. */
export function readOmpxEnv(root: string): Record<string, string> {
  const p = join(root, OMPX_ENV);
  if (!existsSync(p)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(p, "utf-8").split("\n")) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m) out[m[1]] = expand(m[2].trim());
  }
  return out;
}

/** 러너가 쓸 omp 실행 파일 — env OMP_BIN 이 ompx.env 를 덮는다. 둘 다 없으면 PATH 의 `omp`. */
export function resolveOmpBin(root: string): { bin: string; source: "env" | "ompx.env" | "default" } {
  const env = (process.env.OMP_BIN ?? "").trim();
  if (env) return { bin: expand(env), source: "env" };
  const f = readOmpxEnv(root).OMP_BIN;
  return f ? { bin: f, source: "ompx.env" } : { bin: "omp", source: "default" };
}

/** 행·메시지에 남기는 출처 한 줄 — `<HEAD 10자>@<upstream 머지 지점 10자>`. */
export function formatOmpRev(rev: Record<string, string> | null): string | null {
  return rev ? `${rev.head?.slice(0, 10)}@${(rev.upstream ?? rev.base ?? "?").slice(0, 10)}` : null;
}

/** 바이너리 출처(`<실경로>.rev`). 경로가 아닌 이름(`omp`)이거나 사이드카가 없으면 null. */
export function readOmpRev(bin: string): Record<string, string> | null {
  if (!bin.includes("/") || !existsSync(bin)) return null;
  const rev = `${realpathSync(bin)}.rev`;
  if (!existsSync(rev)) return null;
  return Object.fromEntries(readFileSync(rev, "utf-8").split("\n").map((l) => l.match(/^([a-z_]+)=(.*)$/)).filter((m) => m !== null).map((m) => [m[1], m[2]]));
}

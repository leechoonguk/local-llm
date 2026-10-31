/**
 * Project root + 트리 순회 제외 — 훅들이 각자 들고 있던 공통 사실.
 *
 * 실측(전수 확인): projectRoot 파생식이 35개 훅에 복제돼 있었고, 순회 제외
 * 목록은 두 곳이 서로 다르게 들고 있었다. 정책이 아니라 사실인 값은 한 곳에만 둔다.
 */

// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";

/** 훅은 프로젝트 루트 또는 .omp/ 안에서 실행된다 — backend/app 의 존재가 루트의 증거다. */
export function resolveProjectRoot(): string {
  const cwd = process.cwd();
  return existsSync(join(cwd, "backend", "app")) ? cwd : join(cwd, "..");
}

/** 소스 트리 순회에서 건너뛰는 디렉터리 — 우리가 소유하지 않거나 생성물이다. */
export const WALK_EXCLUDES = new Set(["node_modules", "dist", "__pycache__", ".venv", ".pytest_cache", ".ruff_cache"]);

/**
 * 루트 env 쌍의 값 — `.env` 가 있으면 그것, 없으면 커밋된 `.env.example`. docker-compose 가 읽는 그 파일이다.
 *
 * 호스트 포트와 compose 프로젝트 이름의 출처는 이 쌍 하나다. 훅이 포트를 리터럴로 들고 있으면
 * 포트 블록을 바꾼 체크아웃(다른 스택과 나란히 띄우려고 복제한 사본)에서 조용히 남의 스택을 본다.
 */
export function rootEnvValue(key: string, root: string = resolveProjectRoot()): string | null {
  for (const file of [".env", ".env.example"]) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    const m = new RegExp(`^\\s*${key}\\s*=\\s*(.+?)\\s*$`, "m").exec(readFileSync(path, "utf-8"));
    if (m !== null) return m[1];
  }
  return null;
}

/**
 * 호스트 쪽 도구(make·alembic·pytest)에 물려줄 env — 루트 `.env` 가 선언한 키를 걷어 낸다.
 *
 * omp 는 bun 바이너리라 cwd(프로젝트 루트)의 `.env` 를 자기 env 로 읽어 들인다. 그 파일은 compose 가 컨테이너에 넣는 값이라
 * `DATABASE_URL` 이 컨테이너 호스트(`postgres`)를 가리키고, 물려받은 backend 도구는 backend/.env 대신 그 값을 쓴다.
 * 실측(세션 5개): omp 안에서 뒤로 도는 이른 검사의 리비전 사슬 replay 가 11/11 `socket.gaierror` 로 FAIL 을 냈고,
 * 같은 env 의 `alembic check` 는 비교 없이 잠들었다. 모델의 bash 는 셸 env 라 같은 명령이 초록이었다.
 */
export function hostEnv(root: string = resolveProjectRoot()): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  const path = join(root, ".env");
  if (!existsSync(path)) return env;
  for (const m of readFileSync(path, "utf-8").matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)) delete env[m[1]];
  return env;
}

/** 루트 env 가 선언한 호스트 포트(`*_PORT = <숫자>`) — 키 → 값. `.env` 의 값이 `.env.example` 보다 앞선다. */
export function rootHostPorts(root: string = resolveProjectRoot()): Map<string, string> {
  const ports = new Map<string, string>();
  for (const file of [".env", ".env.example"]) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    for (const m of readFileSync(path, "utf-8").matchAll(/^\s*([A-Z][A-Z0-9_]*_PORT)\s*=\s*(\d+)\s*$/gm)) {
      if (!ports.has(m[1])) ports.set(m[1], m[2]);
    }
  }
  return ports;
}

/** 백엔드가 호스트에 내는 포트(`BACKEND_PORT`). 루트 env 가 아예 없을 때만 컨테이너 포트(8000)로 둔다. */
export function backendHostPort(root: string = resolveProjectRoot()): string {
  const declared = rootEnvValue("BACKEND_PORT", root);
  return declared !== null && /^\d+$/.test(declared) ? declared : "8000";
}

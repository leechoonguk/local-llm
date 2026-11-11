import { writtenPaths } from "../lib/hook-tool-paths.ts";
import { APP_LAYERS, layerDepthViolation } from "../lib/backend-layout.ts";

/**
 * Strict-Backend-App-Structure Pre Hook
 *
 * Enforces the documented backend folder structure (backend-domain.md):
 * files may only be created inside recognized locations. Anything else —
 * a new directory under backend/, or a stray file outside the structure —
 * is blocked at write/edit time.
 *
 * Recognized locations:
 *   - backend/app/<allowedDir>/...  (models, schemas, repositories, services,
 *     routers, dependencies, core, batch, tests)
 *   - backend/app/main.py, backend/app/__init__.py (app root files only)
 *   - backend/tests/, backend/alembic/, backend/scripts/ (standard backend dirs)
 *
 * Blocked:
 *   - backend/app/<unknownDir>/...     — new directory under app/ (e.g. adapters/)
 *   - backend/app/<stray>.py           — loose file at app root (only main.py
 *     and __init__.py are allowed)
 *   - backend/<unknownDir>/...         — new directory under backend/ outside the
 *     standard set (e.g. backend/api/, backend/workers/)
 *   - an installed dependency tree     — `.venv/`, `site-packages/`, `node_modules/`
 *     anywhere in the path. Installed code is not this project's code.
 *
 * To add/remove directories: edit the allowlists below. No other logic changes.
 */
const allowedBackendDirs: Record<string, true> = {
  app: true,
  tests: true,
  alembic: true,
  scripts: true,
};

const allowedAppRootFiles: Record<string, true> = {
  "main.py": true,
  "__init__.py": true,
};

// 설치된 의존성 트리 — 추적되지 않는 실행 환경이라 여기 들어간 편집은 변경 목록에 없고 원복도 되지 않는다.
// 실측(decks/harness-history, 보관 383세션): 설치된 패키지를 고친 세션 1 — 자기 테스트가 빨간 원인을 프레임워크로 돌리고
// 서브에이전트 미들웨어에 출력을 심었다. 이 훅이 꺼져 있던 동안이라 막히지 않았고, 편집은 다음 작업의 환경에 남았다.
const INSTALLED_TREE = /(?:^|\/)(\.venv|site-packages|node_modules)\//;

export default function strictBackendAppStructure(pi: ExtensionAPI): void {
  pi.on("tool_call", (event: { toolName: string; input: Record<string, unknown> }, _ctx: unknown) => {
    for (const path of writtenPaths(event.toolName, event.input)) {
      const blocked = structureViolation(path);
      if (blocked !== null) return blocked;
    }
  });
}

/**
 * The structure decision for one path, or null when it is allowed.
 *
 * Split out of the handler so both payload shapes reach the same rules: `write`
 * carries one `path`, `edit` names its files inside the patch, and reading only
 * `input.path` let every `edit` through (measured).
 */
function structureViolation(path: string): { block: true; reason: string } | null {
  // Installed dependencies come first: the path names no project location at
  // all, so the layout messages below would point the reader the wrong way.
  if (INSTALLED_TREE.test(path)) {
    return {
      block: true,
      reason: `\`${path}\` — 설치된 패키지는 이 프로젝트의 코드가 아니다. 여기를 고쳐도 변경에 들어가지 않고 실행 환경만 바뀐다.\n\n고칠 곳은 app/ 과 tests/ 다. 라이브러리가 무엇을 받는지 보려면 테스트에서 대상 모듈이 부르는 이름을 감싸 인자를 기록하세요.`,
    }
  }

  // backend/app/<subdir>/... — known app subdirectories only.
  // The directory set and each layer's depth come from one declaration
  // (`lib/backend-layout.ts`) — the same one the read-side traversal and the
  // hook meta-check derive from, so the write gate cannot drift from what the
  // scans assume. Before the depth rule, `routers/sub/x.py` passed this gate
  // and would then have been seen by no router scan at all.
  const appMatch = path.match(/(?:^|\/)backend\/app\/([^/]+\/.*)$/)
  if (appMatch) {
    const appRelative = appMatch[1]
    const subdir = appRelative.split("/")[0]
    if (APP_LAYERS[subdir] === undefined) {
      return {
        block: true,
        reason: `\`${subdir}\` — backend/app/ 하위에 새 디렉토리 생성 금지\n\n기존 구조만 사용하세요:\n  ${Object.keys(APP_LAYERS).join(", ")}`,
      }
    }
    const depth = layerDepthViolation(appRelative)
    if (depth !== null) {
      return { block: true, reason: `\`backend/app/${appRelative}\` — ${depth}` }
    }
    return null
  }

  // backend/app/<file> — only main.py and __init__.py live at the app root.
  const appFileMatch = path.match(/(?:^|\/)backend\/app\/([^/]+)$/)
  if (appFileMatch) {
    const file = appFileMatch[1]
    if (!allowedAppRootFiles[file]) {
      return {
        block: true,
        reason: `\`backend/app/${file}\` — app 루트에는 main.py와 __init__.py만 허용\n\n모듈은 표준 디렉토리 안에 두세요:\n  models, schemas, repositories, services, routers,\n  dependencies, core, batch, tests`,
      }
    }
    return null
  }

  // backend/<subdir>/... — standard backend directories only.
  const backendMatch = path.match(/(?:^|\/)backend\/([^/]+)\//)
  if (backendMatch) {
    const subdir = backendMatch[1]
    if (!allowedBackendDirs[subdir]) {
      return {
        block: true,
        reason: `\`backend/${subdir}\` — backend/ 하위 비표준 위치 생성 금지\n\n인정 위치만 사용하세요:\n  app, tests, alembic, scripts\n\n(.http 파일은 저장소 루트 api/ 디렉토리)`,
      }
    }
  }

  return null
}

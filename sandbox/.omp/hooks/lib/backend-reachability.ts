// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readdirSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";

/**
 * What in `backend/app/` is reachable from something that can actually run.
 *
 * The frontend has this shape already: `check-frontend-contract` refuses a
 * service function no hook calls and a hook no screen renders, because "a
 * feature that was never built" looks exactly like a finished one from inside
 * its own layer. The backend had no counterpart, so the same shape survived
 * here: two `*ServiceDep` aliases nobody injected, kept alive by a rule that
 * demanded one per domain.
 *
 * An entry point is what the outside world can start: a router endpoint, a
 * scheduled batch job, or the lifespan. Tests do not count — that is the whole
 * point of the check, and it is why the frontend version reads screens rather
 * than test files.
 */

/** The layers whose public surface must be reachable. */
const CALLABLE_LAYERS = ["services", "repositories"] as const;

/**
 * Methods the 5-layer template requires of every domain (rule://backend-domain),
 * whether or not that domain publishes a router. They are the table's access
 * surface, not a feature someone forgot to wire, so their existence is
 * explained by the template and this check leaves them alone. Anything beyond
 * them was written for a reason, and an unreachable reason never landed.
 */
const TEMPLATE_VERB = /^(get|list|create|update|delete)(?:_(\w+))?$/;

/**
 * 템플릿 메서드인가 — 동사만이거나, 동사 뒤 명사가 그 모듈의 명사(`step.py` 의 `get_step`·`list_steps`)일 때만.
 * 예전엔 동사로 시작하면 다 면제였다. 실측(r8·r9, 세션 3개): 아무도 부르지 않는 `list_groups`·`get_by_pklt_cd` 를
 * 원장 리포지토리에 더하고 커버리지 테스트에 10분 넘게 썼는데, 이 검사는 둘 다 템플릿으로 보고 지나쳤다.
 */
function isTemplateMethod(method: string, path: string): boolean {
  const m = TEMPLATE_VERB.exec(method);
  if (m === null) return false;
  if (m[2] === undefined) return true;
  const noun = m[2].replace(/ies$/, "y").replace(/(?:ches|shes|sses|xes)$/, (x) => x.slice(0, -2)).replace(/(?<!s)s$/, "");
  const stem = (path.split("/").pop() ?? "").replace(/\.py$/, "");
  return stem === noun || stem.endsWith(`_${noun}`) || noun.endsWith(`_${stem}`);
}

export interface DeadSurface {
  label: string;
  detail: string;
}

export function collectBackendReachability(projectRoot: string): DeadSurface[] {
  const app = join(projectRoot, "backend", "app");
  if (!existsSync(app)) return [];

  const sources = new Map<string, string>();
  collectPython(app, app, sources);

  return [...checkDeadAliases(sources), ...checkDeadMethods(sources)];
}

/**
 * A `*ServiceDep` alias is `Annotated[X, Depends(...)]`, and only an endpoint
 * signature can consume one. Declared without a caller it is the backend's
 * "endpoint constant declared and never called": a wire to a socket that was
 * never installed.
 */
function checkDeadAliases(sources: Map<string, string>): DeadSurface[] {
  const dead: DeadSurface[] = [];
  const depsPath = "dependencies/services.py";
  const deps = sources.get(depsPath);
  if (deps === undefined) return dead;

  for (const match of deps.matchAll(/^(\w+Dep)\s*=\s*Annotated\[/gm)) {
    const alias = match[1];
    const used = [...sources].some(
      ([path, content]) => path !== depsPath && new RegExp(`\\b${alias}\\b`).test(content),
    );
    if (used) continue;
    // 고치는 길을 말한다 — 결과만 말하던 문구에 세션이 고칠 곳을 찾지 못하고 같은 위반을 되풀이했다.
    dead.push({
      label: `app/${depsPath}`,
      detail:
        `${alias} is declared and injected nowhere — a DI alias is read by an endpoint ` +
        "signature and nothing else, so one without a router is a wire to no socket; take it " +
        `as a parameter (\`<name>: ${alias}\`) of the endpoint in app/routers/ that needs it, ` +
        "or delete the alias",
    });
  }
  return dead;
}

/**
 * A public method beyond the template with no caller anywhere in `app/`.
 *
 * Matched as `.name` rather than `.name(`: a `@property` is read without
 * parentheses (`service.last_call_id`), and demanding the call form reported
 * every property in the tree as dead.
 */
function checkDeadMethods(sources: Map<string, string>): DeadSurface[] {
  const dead: DeadSurface[] = [];
  for (const [path, content] of sources) {
    if (!CALLABLE_LAYERS.some((layer) => path.startsWith(`${layer}/`))) continue;
    for (const match of content.matchAll(/^ {4}(?:async )?def ([a-z]\w*)\(/gm)) {
      const method = match[1];
      if (method.startsWith("_") || isTemplateMethod(method, path)) continue;
      const used = [...sources].some(
        ([other, source]) => other !== path && new RegExp(`\\.${method}\\b`).test(source),
      );
      if (used) continue;
      // 고치는 길을 말한다 — 결과만 말하던 문구에 세션이 고칠 곳을 찾지 못하고 같은 위반을 되풀이했다.
      // 세는 것은 다른 app/ 모듈의 `.이름` 호출뿐이라 그 셋을 그대로 적는다.
      dead.push({
        label: `app/${path}`,
        detail:
          `${method} is called by nothing in app/ — a method beyond the CRUD template was ` +
          "written for a purpose, and one no entry point can reach is a purpose that never landed; " +
          `call it as .${method}(…) from the router, service or batch job under app/ that needs it ` +
          "(a call from its own file or from tests does not count), rename it " +
          `_${method} if only its own class uses it, or delete it`,
      });
    }
  }
  return dead;
}

function collectPython(root: string, directory: string, into: Map<string, string>): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === "__pycache__") continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      collectPython(root, path, into);
      continue;
    }
    if (!entry.name.endsWith(".py") || entry.name === "__init__.py") continue;
    into.set(path.slice(root.length + 1), readFileSync(path, "utf-8"));
  }
}

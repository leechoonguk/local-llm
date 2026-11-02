/**
 * Strict-Additive-Writes Pre Hook
 *
 * An additive task must not wipe existing code. Measured failure class: asked
 * to ADD a domain, a local model rewrote a shared file and dropped lines that
 * other domains depended on (alembic/env.py lost the `user` model import —
 * recorded as a destructive regression). The write/edit path that loses the
 * most at once is a full-file `write` onto an existing source file; the shell
 * twin is a `>` truncation. Both are blocked with guidance toward targeted
 * edits — `edit` changes survive, wholesale rewrites forget.
 *
 * 등록/배선의 판정 기준(재정립): **줄의 모양이 아니라 항목의 생존**이다. 편집 뒤에도
 * 같은 형태의 항목이 파일 어딘가에 남으면(중복 제거, 같은 패치 안의 이동) 손실이 아니다. 마지막
 * 하나가 사라질 때만 막는다. 그리고 조용히 사라지는 곳에서만 막는다 — 테스트 파일의 import 소실은
 * 수집 단계에서 즉시 터지므로 이 가드의 대상이 아니다.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readFileSync, statSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { basename, dirname, resolve } from "node:path";
// @ts-expect-error — Node builtin, not project-compiled
import { spawnSync } from "node:child_process";

const MIN_LINES = 12;        // files smaller than this are cheap to rewrite honestly
const RETAIN_FLOOR = 0.5;    // block when less than half of the existing lines survive

export default function strictAdditiveWrites(pi: any) {
  pi.on("tool_call", (event: { toolName: string; input: Record<string, unknown> }, _ctx: unknown) => {
    const toolName = String(event.toolName ?? "");

    if (toolName === "bash" || toolName === "eval") {
      // 지키는 것은 HEAD 에 있던 코드다 — 세션이 만든 파일을 다시 쓰는 것은 자기 작업이다. 실측(세션 32개): write·`>` 차단
      // 7건이 전부 세션이 만든 파일이었고(`migrate-gen` 이 만든 빈 리비전을 채우려던 것 포함), 그중 한 세션은 막힌 마이그레이션을
      // 고치지 못한 채 DB 이력을 손으로 맞추다 끝났다. 반대로 eval 의 `open(…, "w")` 는 이 가드가 보지 않아 두 번 새었다.
      const body = String(event.input.command ?? event.input.code ?? "");
      const target = toolName === "bash"
        ? body.match(/(?<![>\d&])>\s*([\w@./-]+\.(?:py|ts|tsx|js|mjs|md|yml|yaml|toml|json|http))\b/)?.[1]
        : body.match(/\bopen\(\s*(?:r|f)?["']([^"']+\.(?:py|ts|tsx|js|mjs|md|yml|yaml|toml|json|http))["']\s*,\s*["']w/)?.[1] ??
          body.match(/Path\(\s*["']([^"']+\.(?:py|ts|tsx|js|mjs|md|yml|yaml|toml|json|http))["']\s*\)\.write_text\(/)?.[1];
      if (!target) return;
      const head = headLines(resolve(process.cwd(), target));
      if (head === null || head.size < MIN_LINES) return;
      return {
        block: true,
        reason:
          `${toolName === "bash" ? `\`> ${target}\`` : "this eval"} overwrites ${target}, which holds committed code — ` +
          "change it with the edit tool (targeted old/new text), or append with >>. Files this session created can be rewritten freely.",
      };
    }

    if (toolName === "edit" && typeof (event.input as any).input === "string") {
      // omp 18 patch form, measured: {path, input: "[rel#TAG]\nPUT 12.:\n+line..."}.
      // Grammar observed in sessions: `PUT N:`/`PUT N.:` REPLACE line N; `PUT N+k@:`/`PUT N+k:`
      // INSERT after line N. The services.py wholesale swap (User->Notice, 7th observation of
      // the replace-instead-of-add habit — frontier models do it in omp too) arrived as a
      // replace-form PUT on the user import line. Destruction is blocked, not advised.
      const patch = String((event.input as any).input);
      // 경로는 세 곳에 있을 수 있다: `path`(깨끗), `path`+내용 태그(`main.py#0D77`), 또는 패치 본문의
      // `[상대경로#TAG]` 헤더. 전수 점검: 편집 2,923건 중 2,230건은 `path` 자체가 없고
      // 440건은 태그가 붙어 있었다 — 둘 다 fail-open 으로 빠져서 이 가드는 **91% 무동작**이었다.
      const header = /^\s*\[([^\]\n#]+)/.exec(patch);
      const rawPath = String(event.input.path ?? "").replace(/#[0-9A-Fa-f]{4}$/, "") || (header?.[1] ?? "");
      const path = rawPath;
      const abs = path.startsWith("/") ? path : resolve(process.cwd(), path);
      const fileText = safeRead(abs);
      if (fileText === null) return; // 빈 path→cwd(디렉터리) 등 — EISDIR 클래스 fail-open
      const fileLines = fileText.split("\n");
      // 이 패치가 **더하는** 줄 전부(op 를 가리지 않고 모은다). 한 패치 안에서 옮기는 편집
      // (여기서 지우고 저기에 다시 넣기)은 손실이 아니다 — 항목 생존 판정에 함께 넣는다.
      const patchAdds = [...patch.matchAll(/(?:^|\n)PUT \d+(?:\+\d+@?)?(?:\.?=\d+)?\.?:\n((?:(?!PUT \d|CUT \d)[^\n]*(?:\n|$))+)/g)]
        .flatMap((m) => m[1].split("\n").map((l) => l.replace(/^\+/, "").trim()).filter(Boolean));
      // 등록 보호는 **조용히 사라지는 곳** 에만 건다. 테스트 파일에서 import 가 없어지면 수집 단계에서
      // 즉시 터지고(F821·ImportError) 게이트가 초 단위로 잡는다 — 거기서까지 막으면 자기 파일을 고치는
      // 정당한 편집이 갇힌다(실측: 방금 자기가 쓴 test_notice.py 의 import 를 고치다 2회 연속 차단).
      const isTestPath = /(^|\/)tests?\//.test(path) || /(^|\/)test_[^/]*\.py$/.test(path) || /\.(spec|test)\.[jt]sx?$/.test(path);
      // 의도 프로토콜(사용자 설계): 차단은 "실수 교체"만 걸러내는 장치다.
      // 진짜 교체 의도는 편집에 `# intent: replace` 마커를 실어 명시하면 통과한다 —
      // 추가를 원하면 삽입형으로, 교체를 원하면 선언하고 교체한다.
      const intendedReplace = /#\s*intent:\s*replace/i.test(patch);
      // 본문 줄의 `+` 접두는 **선택**이다 — 배포 셀에서 접두 없는 형식(`PUT 233:\n api_router...`)
      // 으로 등록 줄이 교체됐는데 파서가 통째로 놓쳤다(실측, 회귀 1건).
      // 삭제형(`CUT N`, `CUT N.=M`)은 문법에 아예 없었다 — 등록 줄을 지우는 가장 직접적인 형태인데
      // 통과했다(전수 점검에서 154건/66세션). 지운 줄이 등록·import 면 막는다.
      if (!intendedReplace && !isTestPath) {
        for (const cut of patch.matchAll(/(?:^|\n)CUT (\d+)(?:\.?=(\d+))?/g)) {
          const from = Number(cut[1]), to = Number(cut[2] ?? cut[1]);
          const lost = lostEntries(fileLines, from, to, patchAdds);
          if (lost.length > 0) {
            return {
              block: true,
              reason: `\`${path}\` ${from}${to > from ? `-${to}` : ""}행을 지우면 \`${lost.join(", ").slice(0, 60)}\` 가 ` +
                "이 파일 어디에도 남지 않는다 — 등록은 누적되는 것이라 사라지면 다른 도메인이 조용히 배선에서 빠진다. " +
                "옮기는 중이라면 같은 패치에 새 위치의 삽입(`PUT M+1@:`)을 함께 실어라(그러면 통과한다). " +
                "정말 없애야 하면 `# intent: replace` 를 실어라.",
            };
          }
        }
      }
      // `PUT N.=M:` 은 N..M 을 통째로 갈아끼우는 범위 교체다. 전수 점검에서 **1,109건/131세션**으로
      // 가장 흔한 교체 형태인데 예전 문법이 못 잡았다. 범위의 모든 줄을 대상으로 본다.
      for (const op of patch.matchAll(/(?:^|\n)PUT (\d+)(\+\d+@?)?(?:\.?=(\d+))?\.?:\n((?:(?!PUT \d|CUT \d)[^\n]*(?:\n|$))+)/g)) {
        if (op[2]) continue; // insert form — additive, fine
        if (intendedReplace) continue; // declared intent — the replacement stands
        const rangeEnd = Number(op[3] ?? op[1]);
        if (!isTestPath) {
          const lost = lostEntries(fileLines, Number(op[1]), rangeEnd, patchAdds);
          if (lost.length > 0) {
            return {
              block: true,
              reason: `\`${path}\` ${op[1]}${rangeEnd > Number(op[1]) ? `-${rangeEnd}` : ""}행을 갈아끼우면 ` +
                `\`${lost.join(", ").slice(0, 60)}\` 가 이 파일 어디에도 남지 않는다 — 기존 항목을 모두 유지한 채 ` +
                "새 이름을 더하라(한 줄짜리 목록이면 그 줄에 이름을 덧붙이면 된다). 정말 지워야 하면 `# intent: replace` 를 실어라.",
            };
          }
        }
        const target = (fileLines[Number(op[1]) - 1] ?? "").trim();
        if (!target) continue;
        const bodyLines = op[4].split("\n").map((l) => l.replace(/^\+/, "").trim()).filter(Boolean); // 접두 있으면 벗기고, 없으면 그대로
        const retained = bodyLines.includes(target);
        if (retained) continue;
        // 보편 규칙: 형제 치환(sibling swap). 관측된 7건 전부 "뼈대는 같고 식별자만
        // 다른" 줄로의 교체였다(user->notice). 프레임워크 무관: 식별자 마스킹 후
        // 뼈대가 동일하고 식별자가 2군데 이상 갈리면, 추가 과제에서 형제는 공존해야
        // 한다 — 교체가 아니라 삽입으로 유도한다. (값 수정 x=1->x=2, 단일 인자 교체
        // compute(y)->compute(z) 는 통과 — 오탐 경계는 프루프 15-19.)
        // 등록/배선 줄은 **누적되는 것**이라 교체 자체가 사고다 — 식별자 하나만 바뀌어도
        // (include_router(user) → include_router(notice)) 다른 도메인이 라우팅에서 사라진다.
        // 배포 셀에서 정확히 이 형태로 회귀 1건이 났고, 형제치환 규칙(식별자 2개
        // 이상)에는 안 걸렸다. 경로 목록이 아니라 **줄 모양**으로 판정한다(프레임워크 무관).
        // 등록 줄은 **누적된다** — 그래서 판정은 "같은가"가 아니라 "잃었는가"다. 한 줄짜리 import
        // 목록에 이름을 더하려면 그 줄을 고칠 수밖에 없으므로, 글자 동일성을 요구하면 정당한 배선이
        // 통째로 막힌다(실측: 그 상태에서 세션이 라우터 등록을 끝내지 못했다).
        const sibling = bodyLines.find((b) => siblingSwap(target, b));
        if (sibling) {
          return {
            block: true,
            reason:
              `this edit REPLACES \`${target.slice(0, 60)}\` with its sibling \`${sibling.slice(0, 60)}\` — ` +
              "if you meant to ADD, keep the old line and use the insert form " +
              `(\`PUT ${op[1]}+1@:\`) for the new one. If you truly mean to REPLACE it, resend the same ` +
              "edit with a `# intent: replace` comment line included.",
          };
        }
      }
      return;
    }

    if (toolName === "edit") {
      // Legacy field shape: {path, old_string, new_string}
      // or {path, edits: [{old_string, new_string}]}.
      const pairs: Array<{ old_string?: unknown; new_string?: unknown }> =
        Array.isArray((event.input as any).edits) ? (event.input as any).edits : [event.input as any];
      // 지키는 것은 **기존 코드**(HEAD 에 있던 줄)다. 세션이 새로 만든 파일, 그리고 기존 파일 안이라도 세션이 직접
      // 써 넣은 줄은 자기 코드라 고치고 지울 수 있어야 한다. 실측(edit.mode replace 세션 11개): 막힌 edit 대부분이
      // 방금 쓴 파일에서 안 쓰는 import 를 지우는 lint 수정이었고, 한 세션은 자기가 기존 저장소에 넣은
      // `async with self.session.begin():`(중첩 트랜잭션 오류의 원인)을 걷어내려다 8번 막혀 TO 로 끝났다.
      const path = String(event.input.path ?? "").replace(/#[0-9A-Fa-f]{4}$/, "");
      const head = path ? headLines(resolve(process.cwd(), path)) : null;
      if (head === null) return;
      // 테스트 파일의 import 소실은 수집 단계에서 즉시 터진다 — 위 hashline 분기와 같은 제외.
      const isTestPath = /(^|\/)tests?\//.test(path) || /(^|\/)test_[^/]*\.py$/.test(path) || /\.(spec|test)\.[jt]sx?$/.test(path);
      for (const pr of pairs) {
        const oldStr = String(pr.old_string ?? "");
        const newStr = String(pr.new_string ?? "");
        if (!oldStr) continue;
        // (a) Replacing an existing import line — the measured env.py class:
        // asked to ADD a model import, the model swapped the `User` line for
        // `Notice`. A replaced import is wiped code; add alongside instead.
        const oldImports = meaningfulLines(oldStr).filter((l: string) => /^(from\s+\S+\s+import\b|import\s+\S)/.test(l));
        // 사라진 것은 줄이 아니라 항목이다 — `from x import A, B` → `from x import A, B, C` 는 확장이지 교체가 아니다
        // (실측: import 목록 확장 26건 중 24건이 막혔다).
        // 괄호로 여러 줄에 걸친 import 는 한 줄로 접어 읽는다 — 한 줄 목록을 괄호 목록으로 바꾼 편집이 항목을 전부 잃은 것으로
        // 보여 막혔다(r7).
        const newKeys = new Set(meaningfulLines(newStr.replace(/\(([^()]*)\)/g, (_m: string, g: string) => `(${g.replace(/\s+/g, " ")})`)).flatMap(entryKeys));
        const dropped = oldImports.filter((l: string) => !newStr.includes(l) && head.has(l) &&
          entryKeys(l).some((k) => !newKeys.has(k)));
        // "새 import" 는 old_string 에 없던 import 줄이다. 남아 있는 이웃 import 를 새 것으로 세면
        // import 하나를 지우기만 하는 편집이 "교체" 로 막힌다(실측, 위 replace 세션).
        const oldSet = new Set(meaningfulLines(oldStr));
        const addsImport = meaningfulLines(newStr).some((l: string) => /^(from\s+\S+\s+import\b|import\s+\S)/.test(l) && !oldSet.has(l));
        if (!isTestPath && dropped.length > 0 && addsImport) {
          return {
            block: true,
            reason:
              `this edit replaces an existing import (\`${String(dropped[0]).slice(0, 60)}\`) with a new one — ` +
              "an additive task adds its import alongside; existing imports register models/behavior " +
              "other code depends on. Keep the old line and add yours next to it.",
          };
        }
        // (b) Unwrapping surviving code: deleting a context/try wrapper line
        // while its body stays. Measured class: `async with self.session.begin():`
        // removed from an existing service, silently dropping transaction
        // management — a small edit invisible to the other rules.
        const wrapper = (l: string) => /^(?:async\s+)?with\b.*:$/.test(l) || /^try\s*:$/.test(l);
        const newSetW = new Set(meaningfulLines(newStr));
        // 감싼 줄과 그 다음 줄이 HEAD 에서도 붙어 있어야 기존 래퍼다 — `try:` 같은 흔한 줄은 파일 어딘가에 늘 있어서, 이 세션이
        // 넣은 디버그 래퍼를 걷어내는 편집까지 막았다(decks/harness-history: 7회 모두 그 모양, 모델은 셸 덮어쓰기로 우회했다).
        const oldLines = meaningfulLines(oldStr);
        const pairs = head.size && oldLines.some(wrapper) ? headPairs(resolve(process.cwd(), path)) : new Set<string>();
        const droppedWrappers = oldLines.filter((l: string, i: number) =>
          wrapper(l) && !newSetW.has(l) && head.has(l) && i + 1 < oldLines.length && pairs.has(`${l}\n${oldLines[i + 1]}`));
        const retainedOthers = meaningfulLines(oldStr).filter((l: string) => !wrapper(l) && newSetW.has(l)).length;
        // 테스트 파일은 제외 — 디버그로 넣은 `try:` 를 걷어내는 편집이 5건 모두 막혔다(트랜잭션 래퍼는 앱 코드의 일이다).
        if (!isTestPath && droppedWrappers.length > 0 && retainedOthers > 0) {
          return {
            block: true,
            reason:
              `this edit removes \`${String(droppedWrappers[0]).slice(0, 60)}\` while keeping the code it wraps — ` +
              "an additive task must not strip existing context/transaction wrappers from surviving code.",
          };
        }
        // 블록 삭제 판정((c) 줄 집합의 30% 미만 생존)은 걷어냈다(r11): r6~r11 셀 42개에서 21회 발화, 21회 모두 오탐 —
        // 모델이 HEAD 블록을 본떠 넣은 자기 중복 블록을 지우는데, 흔한 줄(`connection.execute(` 등)이 HEAD 에도 있어 HEAD 코드로
        // 세였다. 막힌 세션은 eval·git 복원으로 우회하다 ~8분을 썼다. 통째 덮어쓰기는 아래 write 분기가 계속 막는다.
      }
      return;
    }

    if (toolName !== "write") return;
    // 내용 태그(`main.py#0D77`)가 붙어 오면 확장자 판정이 빗나가 이 가드가 조용히 통과한다.
    const path = String(event.input.path ?? "").replace(/#[0-9A-Fa-f]{4}$/, "");
    if (!/\.(?:py|ts|tsx|js|mjs|yml|yaml|toml|json|http)$/.test(path)) return;
    const abs = resolve(process.cwd(), path);
    // 비교 대상은 HEAD 의 줄이다 — 세션이 만든 파일(HEAD 에 없음)과 세션이 넣은 줄은 자유롭게 다시 쓸 수 있다.
    const head = headLines(abs);
    if (head === null) return;
    const oldLines = [...head];
    if (oldLines.length < MIN_LINES) return;
    const newSet = new Set(meaningfulLines(String(event.input.content ?? event.input.text ?? "")));
    const retained = oldLines.filter((l: string) => newSet.has(l)).length / oldLines.length;
    if (retained >= RETAIN_FLOOR) return;
    return {
      block: true,
      reason:
        `overwriting ${path} drops ~${Math.round((1 - retained) * 100)}% of its existing lines — ` +
        "the task adds code, it does not replace the file. Use the edit tool for targeted " +
        "changes, or include the existing content you mean to keep.",
    };
  });
}


/**
 * 등록 항목을 **형태와 함께** 식별한다 — `import:User`, `register:user`, `dep:SessionDep`.
 *
 * 형태를 붙이는 이유: `include_router(user.router)` 를 `include_router(notice.router)` 로 바꾸면
 * `user` 는 파일 위쪽 import 목록에 글자로는 여전히 있다. 형태를 무시하고 "파일 어딘가에 있나"만
 * 보면 실측된 회귀(라우터 등록 소실)가 그대로 통과한다.
 */
function entryKeys(line: string): string[] {
  const t = line.trim();
  const imp = /^from\s+\S+\s+import\s+(.+)$/.exec(t);
  if (imp) return imp[1].replace(/[()]/g, "").split(",").map((x) => x.trim().replace(/\s+as\s+\S+$/, "")).filter(Boolean).map((e) => `import:${e}`);
  const plain = /^import\s+(\S+)/.exec(t);
  if (plain) return [`import:${plain[1]}`];
  const call = /\b(?:include_router|add_middleware|add_api_route|register|add_url_rule|mount)\s*\(\s*([A-Za-z_][\w.]*)/.exec(t);
  if (call) return [`register:${call[1]}`];
  const dep = /^(\w+Dep)\s*=/.exec(t);
  if (dep) return [`dep:${dep[1]}`];
  return [];
}

/**
 * `from`..`to` 행을 지우거나 갈아끼운 뒤, **이 파일 어디에도 남지 않는** 등록 항목.
 *
 * 판정이 "이 줄이 등록인가" 였을 때 정당한 편집 셋이 갇혔다(실측):
 *  - 자기가 실수로 넣은 중복 등록(`include_router(health.router)` 가 이미 아래에 있는데 위에 또)을
 *    지우지 못했다 — 잃는 것이 없는데도 "그 줄은 등록이다" 로 막혔다.
 *  - 한 패치에서 옮기는 편집(여기서 CUT, 저기에 PUT)이 CUT 만 보고 막혔다.
 *  - 방금 자기가 쓴 테스트 파일의 import 를 고치다 막혔다(호출부 `isTestPath` 로 제외).
 * 남는지만 본다 — 중복 제거·이동은 손실이 아니고, 마지막 하나가 사라지는 것만 손실이다.
 */
function lostEntries(fileLines: string[], from: number, to: number, adds: string[]): string[] {
  const removed: string[] = [];
  for (let n = from; n <= to; n++) removed.push(...entryKeys(fileLines[n - 1] ?? ""));
  if (removed.length === 0) return [];
  const surviving = new Set<string>();
  fileLines.forEach((l, i) => { if (i + 1 < from || i + 1 > to) for (const k of entryKeys(l)) surviving.add(k); });
  for (const l of adds) for (const k of entryKeys(l)) surviving.add(k);
  return [...new Set(removed.filter((k) => !surviving.has(k)))].map((k) => k.split(":").slice(1).join(":"));
}


function siblingSwap(oldLine: string, newLine: string): boolean {
  if (oldLine === newLine) return false;
  const ids = (l: string) => l.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [];
  const skel = (l: string) => l.replace(/[A-Za-z_][A-Za-z0-9_]*/g, "\u0001").replace(/\s+/g, " ").trim();
  if (skel(oldLine) !== skel(newLine)) return false;
  const a = ids(oldLine), b = ids(newLine);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
  return diff >= 2;
}

// 훅은 절대 던지지 않는다 — omp 는 훅 예외를 도구 실패로 승격시켜 edit 자체를
// 죽인다(실측: EISDIR 크래시 13/13 로 한 셀의 edit 이 전멸, ~10분 낭비).
// 읽을 수 없거나 파일이 아니면 null → 검사를 조용히 통과(fail-open).
function safeRead(p: string): string | null {
  try {
    const st = statSync(p);
    if (!st.isFile()) return null;
    return readFileSync(p, "utf-8");
  } catch { return null; }
}

/** HEAD 판 파일의 의미 있는 줄(앞뒤 공백 제거). HEAD 에 없는 파일이거나 git 을 못 부르면 null(fail-open). */
function headLines(abs: string): Set<string> | null {
  try {
    const r = spawnSync("git", ["show", `HEAD:./${basename(abs)}`], { cwd: dirname(abs), encoding: "utf-8", maxBuffer: 1 << 26 });
    if (r.error || r.status !== 0) return null;
    return new Set(meaningfulLines(r.stdout));
  } catch { return null; }
}

/** HEAD 의 이웃한 의미 줄 쌍(`앞\n뒤`). 읽을 수 없으면 빈 집합 — 래퍼 판정이 조용해진다(fail-open). */
function headPairs(abs: string): Set<string> {
  try {
    const r = spawnSync("git", ["show", `HEAD:./${basename(abs)}`], { cwd: dirname(abs), encoding: "utf-8", maxBuffer: 1 << 26 });
    if (r.error || r.status !== 0) return new Set();
    const lines = meaningfulLines(r.stdout);
    return new Set(lines.slice(1).map((l, i) => `${lines[i]}\n${l}`));
  } catch { return new Set(); }
}

function meaningfulLines(content: string): string[] {
  return content.split("\n").map((l: string) => l.trim()).filter((l: string) => l !== "");
}

// 벤치 셀에서 VCS 복원 차단 프루프.
// 근거(2026-08-29, harnessv2 integration 셀): 피험자가 Mode A 로 지워진 참조 구현을
// `git checkout HEAD -- …` 로 되살리고 "make verify 통과"로 종료했다 — 1248초·writes 2·산출물 0/6.
// 게이트는 초록이었지만 측정된 것은 없다. 인터랙티브에서는 정당하므로 셀 모드에서만 막는다.
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
// 피험자 트리 위치의 단일 진실(env LLM_BENCH_SANDBOX, 기본 sandbox).
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const SB = `${REPO}/${SANDBOX_DIR}`;
const mod = await import(pathToFileURL(SB + "/.omp/hooks/pre/strict-no-vcs-publish.ts").href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };
const run = (command) => { let h; mod.default({ on: (_e, f) => { h = f; } }); return h({ toolName: "bash", input: { command } }, {}); };
const blocked = (r) => !!r && r.block === true;

process.env.BENCH_CELL = "1";
check("R1: a cell cannot restore deleted artifacts from HEAD",
  blocked(run("git checkout HEAD -- api/integration.search-library-title.http")));
check("R2: git restore is the same move", blocked(run("git restore --source=HEAD backend/app/models/notice.py")));
check("R3: so is reset --hard", blocked(run("git reset --hard HEAD")));
check("R4: so is stash pop", blocked(run("git stash pop")));
// 범위 축소(2026-08-30 전수 점검): `--oneline` 로그는 내용을 되살리지 않는다. 22건 중 18건이 즉시
// 재시도였고, 그중엔 "이 리비전은 푸시됐나"에 답하려던 호출이 있었다 — 그 질문은 우리 규칙이 만든다.
check("R5: a plain log listing is allowed in a cell", !blocked(run("git log --oneline -5")));
check("R5b: but `git log -p` recovers content and is blocked", blocked(run("git log -p -- backend/app")));
check("R5c: ls-files / merge-base answer 'is it pushed' and pass",
  !blocked(run("git ls-files --error-unmatch backend/app/main.py")) && !blocked(run("git merge-base --is-ancestor HEAD origin/main")));
// 2026-10-25 발견 27: 과제가 전부 greenfield 라 sandbox HEAD = 기준선이다. 자기 변경(`git diff`)과 기준선 원본
// (`git show HEAD:<경로>`)은 정답에 닿지 않는다 — 막았더니 같은 `git show HEAD:…` 를 12회 넘게 되풀이하다 세션이 끝났다.
check("R6: a cell may diff its own changes", !blocked(run("git diff -- backend/app")) && !blocked(run("git diff --stat HEAD")));
check("R6b: but not against another revision", blocked(run("git diff HEAD~3 -- backend/app")) && blocked(run("git diff origin/main")));
check("R6c: nor diff a path outside the tree", blocked(run("git diff -- ../.claude/skills/llm-bench/reference")));
check("R7: commit/push stay blocked in a cell too", blocked(run("git commit -m x")));
check("R8: the reason points at implementing, not recovering", /직접 만들어야/.test(run("git checkout HEAD -- x.py")?.reason ?? ""));
check("R11: a cell may read a baseline file as HEAD has it", !blocked(run("git show HEAD:sandbox/backend/app/agent/roles/report.py")));
check("R11b: but not the reference answers beside the tree", blocked(run("git show HEAD:.claude/skills/llm-bench/reference/answers/derived/x.py")));
check("R11c: nor another revision, nor a bare commit", blocked(run("git show HEAD~1:sandbox/backend/app/main.py")) && blocked(run("git show HEAD")) && blocked(run("git show abc1234")));
check("R11d: the block names the two open shapes", /git diff -- <경로>.*git show HEAD:sandbox/.test(run("git show HEAD~1:x.py")?.reason ?? ""));
check("R12: quoted execSync in an eval body is the same read path", blocked(run("execSync('git show HEAD~2:x.py')")));
check("R13: one closed read in a chain closes the command", blocked(run("git diff -- backend && git log -p -- backend")));
// 2026-10-30(셀 32개 진단): 안내문이 권하는 두 모양이 체인 안에서 막혔다 — 조각이 공백으로 시작했고, `2>/dev/null` 이 리비전으로 읽혔다(4/4).
check("R14: the open shapes pass after `cd … &&` and with a stderr redirect",
  !blocked(run("cd /x/sandbox && git diff HEAD -- backend/app")) && !blocked(run("git show HEAD:sandbox/backend/app/main.py 2>/dev/null")));
check("R14b: a redirect does not open another revision", blocked(run("cd /x && git show HEAD~1:sandbox/x.py 2>/dev/null")));
delete process.env.BENCH_CELL;
check("R9: interactive sessions may restore and read freely",
  !blocked(run("git checkout HEAD -- backend/app/models/notice.py")) && !blocked(run("git show HEAD:x.py")));
check("R10: interactive commit/push still blocked (user-only)", blocked(run("git push origin main")));

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);

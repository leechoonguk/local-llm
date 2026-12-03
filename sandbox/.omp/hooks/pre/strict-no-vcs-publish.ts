/**
 * Strict-No-VCS-Publish Pre Hook
 *
 * Version control belongs to the user (sticky RULES.md, Session Safety: "Never
 * commit or push unless the user explicitly asks"). A hook cannot see intent,
 * but in this workspace the constraint is exact: headless sessions are given a
 * briefing that never requests a commit — and this tree is not a
 * git repository (the enclosing repo tracks it), so any git commit/push here
 * would mutate the enclosing repository. Deny outright; strict-verified-git
 * stays as the quality gate for workspaces where publishing is legitimate.
 */

const GIT_PUBLISH = /(?:^|[&|;()]\s*)(?:sudo\s+)?git(?:\s+-\S+(?:\s+\S+)?)*\s+(?:commit|push)\b/;

// 히스토리를 닫은 세션(환경 변수 BENCH_CELL=1, 세션을 띄우는 쪽이 준다)에서는 VCS 로 산출물을 **되살리는** 것도 막는다.
// 실측: 지워진 구현을 `git checkout HEAD -- …` 로 복원하고 "make verify 통과"로 마친 세션이 있었다 — 쓴 것은 없고
// 게이트만 초록이었다. 인터랙티브에서는 정당한 작업이므로 그 변수가 있을 때만 막는다.
// 그런 세션에서는 **읽기 경로로도** 히스토리에 닿을 수 없다. 이 트리에는 .git 이 없어 git 이 상위 레포로 올라가므로
// `git show HEAD:<경로>`·`git log -p`·`git diff HEAD` 가 다른 리비전의 구현을 그대로 보여준다
// (복원 차단만으로는 부족하다).
const GIT_READ = /(?:^|[&|;()\n'"]\s*)(?:sudo\s+)?git(?:\s+-\S+(?:\s+\S+)?)*\s+(?:show|diff|cat-file|blame|grep)\b|git\s+log\b[^\n]*\s-p\b/;
const GIT_RESTORE = /(?:^|[&|;()]\s*)(?:sudo\s+)?git(?:\s+-\S+(?:\s+\S+)?)*\s+(?:checkout|restore|stash|revert|reset)\b/;

// 그런 세션에 열어 둔 읽기 두 모양. 이 트리의 HEAD 가 곧 기준선이라
// 자기 변경을 보는 `git diff` 와 기준선 원본을 보는 `git show HEAD:<경로>` 는 닫을 이유가 없다. 막아 두니 모델이
// 같은 `git show HEAD:…` 를 3초 간격으로 12회 넘게 되풀이하다 오류 턴으로 세션이 끝났다(decks/harness-history).
// 닫아 두는 것: 다른 리비전(`HEAD~`, 해시, 브랜치 — 부모 레포 히스토리), 이 트리 밖 경로(`..`, 점으로 시작하는 상위 디렉터리),
// `git log -p`·`cat-file`·`blame`·`grep`.
const OUTSIDE = /(?:^|[\s:'"])(?:\.\.\/|\.claude\b|\/)|\breference\b/;
function cellReadAllowed(command: string): boolean {
  // 조각은 앞뒤 공백을 걷고 본다 — `cd … && git diff …` 의 git 조각은 공백으로 시작해 GIT_READ 의 `^` 에 안 걸렸고,
  // 그래서 안내문이 권하는 바로 그 명령이 막혔다(4건). 리다이렉트(`2>/dev/null`)는 리비전 인자가 아니다.
  const segments = command.split(/[;&|\n]+/).map((seg) => seg.trim()).filter((seg) => GIT_READ.test(seg));
  return segments.length > 0 && segments.every((seg) => {
    const m = /\bgit(?:\s+-\S+(?:\s+\S+)?)*\s+(show|diff)\b(.*)$/.exec(seg);
    if (!m) return false;
    const args = m[2].trim().split(/\s+/).filter((a) => a && !/^\d*>/.test(a) && a !== "/dev/null");
    if (m[1] === "show") {
      const refs = args.filter((a) => !a.startsWith("-"));
      return refs.length > 0 && refs.every((a) => /^HEAD:\S+$/.test(a) && !OUTSIDE.test(a.slice(5)));
    }
    const dash = args.indexOf("--");
    const before = (dash < 0 ? args : args.slice(0, dash)).filter((a) => !a.startsWith("-"));
    const paths = dash < 0 ? [] : args.slice(dash + 1);
    return before.every((a) => a === "HEAD") && paths.every((a) => !OUTSIDE.test(a));
  });
}

export default function strictNoVcsPublish(pi: any) {
  pi.on("tool_call", (event: { toolName?: string; input?: Record<string, unknown> }, _ctx: unknown) => {
    if (event.toolName !== "bash" && event.toolName !== "eval") return;
    const command = String(event.input?.command ?? event.input?.code ?? "");
    if (process.env.BENCH_CELL === "1" && GIT_READ.test(command) && !cellReadAllowed(command)) {
      return {
        block: true,
        reason:
          "이 세션에서는 다른 리비전과 이 트리 밖 경로의 히스토리가 닫혀 있다. 열려 있는 것은 둘이다: " +
          "자기 변경은 `git diff -- <경로>`, 기준선 원본은 `git show HEAD:sandbox/<경로>`. 같은 명령을 다시 보내도 결과는 같다.",
      };
    }
    if (process.env.BENCH_CELL === "1" && GIT_RESTORE.test(command)) {
      return {
        block: true,
        // 출구를 댄다 — 결과만 말하던 문구에 HEAD 동작을 보려던 `git stash` 가 9회 연속 막혔고 모델은 셸 이상으로 여겼다
        // (decks/harness-history, 같은 문구 발화 세션 3개).
        reason:
          "이 세션에서는 VCS 로 파일을 되살리거나 변경을 치워 둘 수 없다(checkout·restore·stash·revert·reset) — " +
          "지워진 파일은 명세와 남아 있는 코드의 규약을 보고 직접 만들어야 한다. 기준선 원본은 `git show HEAD:sandbox/<경로>`, " +
          "자기 변경은 `git diff -- <경로>` 로 본다. 같은 명령을 다시 보내도 결과는 같다.",
      };
    }
    if (!GIT_PUBLISH.test(command)) return;
    return {
      block: true,
      reason:
        "git commit/push is user-only in this workspace (RULES.md, Session Safety). " +
        "Leave the worktree as the deliverable; the user publishes it.",
    };
  });
}

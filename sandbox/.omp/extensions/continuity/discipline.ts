/**
 * Session Discipline — zero-base redesign from measured lessons
 * (측정 이력: `decks/harness-history`).
 *
 * Design system (every principle carries its measurement):
 *  1. Knowledge lives in docs. The rulebook checklist + Exemplar Map took the
 *     hookless REST gate to 2/2 (fixed-harness-baseline). Docs are for WHAT.
 *  2. Behavior moves only through runtime messages. Injected turn-time
 *     messages worked every time they fired (verify nudge pulled the first
 *     verification from 25+ to ~14 minutes; finish-check redirected four real
 *     finishes; red re-drives led to green recoveries). Static doc directives
 *     for tool choice or work order were adopted zero times in two campaigns
 *     and were removed. Hooks are for WHEN.
 *  3. Sickness is wall time only. Turn counts over-fire on fast turns and
 *     under-fire on slow ones (both measured); 7m stall / 12m red-age.
 *  4. Start early, guard the finish. The two green hook cells shared exactly
 *     these two levers; everything in between belongs to the model.
 *  5. Destruction is blocked, not advised (strict-* pre hooks + the verify
 *     gate). This module only nudges and cuts; it never blocks.
 *
 * 남은 신호는 마감 게이트 하나다. 건강한 세션이 받는 메시지는 테스트를 썼을 때의 요구 규칙 점검 한 번뿐이다(요구서가 적은
 * 산출물을 다 바꿨다면 — 남았으면 그 목록이 그 앞에 한 번 온다).
 * 배선 줄 소실 알림(REG-WATCH)은 걷어냈다 — 오래 발화 0 이었고(측정 이력: `decks/harness-history`), 사라진 등록 줄은
 * additive 가드와 check-* 가 잡는다.
 *
 *  - 마감 게이트  변경 이후 그 변경을 덮는 검증(단위 테스트·lint·typecheck·check-*)이 성공하지 않았는데
 *    세션이 끝나려 하면 막는다. 루트 `make verify` 전수 검증은 작업을 넘긴 뒤 한 번 돈다.
 *    빨간 검증 위에서 "끝났다"고 선언하는 것을 잡는 장치다(END_GATE_MAX 만큼 재구동).
 *    검증이 다 초록인 첫 마감에는, 테스트를 썼다면, 요구서의 규칙마다 그것을 단언하는 테스트가 있는지 한 번 묻는다.
 *
 * 이 모듈은 밀기만 하고 막지 않는다. 컨텍스트 조작은 하지 않는다 — 창 관리는 omp 소관이다.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { relative, resolve } from "node:path";
import { requirementDocFiles, untouchedDeliverables } from "../checkpoint/checkpoint.ts";

// 마감을 푸는 검증: 바뀐 단위를 덮는 명령이면 된다. 루트 전수 게이트는 작업을 넘긴 뒤 한 번 돈다.
// 매 작업 끝에 전수 게이트를 요구하면 한 번이 수 분에서 십수 분이었고 작업 하나에 서너 번 돌았다 —
// 단위 검증으로 마감하고 전수는 한 번만 돈다.
/**
 * 단위 검증 — 변경을 덮는 테스트·lint·typecheck. 마감의 필요조건 1.
 * `make test-fast t=<파일>` 은 바뀐 단위의 테스트 그 자체라 센다 — 예전에 뺀 것은 "루트 전수 게이트만 마감" 시절의
 * 잔재였다. 마감 차단이 실제로 닿게 된 뒤 이 구멍이 드러났다: 피험자가 해당 테스트와 `check-changed` 를 초록으로 돌리고도
 * "nothing has verified" 차단을 상한(8)까지 받았다 — 한 셀에서 차단마다 같은 두 명령을 되풀이하며 ~6분. `make check-changed` 도 센다 — 바뀐 서브트리의
 * lint·typecheck 와 백엔드 스위트를 커버리지째 돌므로 단위 검증을 포함한다.
 */
const UNIT_RE = /\bmake\b[^|;&]*\b(?:(?:verify|test(?:-fast)?|check-changed)\b|lint\b|typecheck\b)|\bpytest\b|\bvitest\b|\bnpm\s+(?:run\s+)?(?:test|lint|typecheck|build)\b/;
/**
 * 하네스 검증 — 바뀐 파일을 범위로 선언한 check-* 집합. `make check-changed` 가 고르고, 루트 `make verify` 는 전부 돈다.
 * 마감의 필요조건 2. 실측(P9 선별, 셀 3개): 피험자가 pytest 를 11~21회 돌리고 check-* 는 0회 — 고아 메서드·계약 위반은
 * 테스트 초록 위에서 채점에 가서야 드러났다. 좁은 `make check-<name>` 은 어느 조건도 채우지 않는다("해당"을 모델이 고르면 빠진다).
 */
function isHarnessVerification(cmd: string): boolean {
  if (/\bmake\b[^|;&]*\bcheck-changed\b/.test(cmd)) return true;
  return /\bmake\b(?:\s+-[a-zA-Z]+)*\s+verify\b(?![-\w])/.test(cmd) && !/\bcd\s|-C\s/.test(cmd);
}
const VERIFY_RE = /\bmake\b[^|;&]*\b(?:(?:verify|test(?:-fast)?)\b|lint\b|typecheck\b|check-[a-z-]+)|\bpytest\b|\bvitest\b|\bnpm\s+(?:run\s+)?(?:test|lint|typecheck|build)\b|\bnode\s+\.omp\/hooks\/post\/check-[a-z-]+\.ts\b/;
// 절대 상한: 성장 기반 예산만으로는 **정체된 세션**을 못 잡는다 — 축소판 첫 셀에서
// ctx 96,074·턴 183초까지 갔는데 컷이 한 번도 안 걸렸다(증가폭이 예산에 못 미쳐서다).
// 질병 컷을 되살리지 않고 같은 구멍을 막는 최소 장치다. 창을 모르면(0) 적용하지 않는다.
// 창의 이 비율을 넘으면 성장과 무관하게 컷. 셀마다 켜고 끌 수 있게 환경변수로 뺀다(0 이면 끔) —
// 하네스를 고치지 않고 같은 조건에서 두 팔을 번갈아 돌리기 위해서다(rest 분산 판정용).
const END_GATE_MAX = 2;              // red-finish re-drives
const ERROR_RESUME =
  "The previous turn ended with a runtime error, not with your work finished. " +
  "Nothing you changed has been verified since. Re-run the verification that covers " +
  "what you touched and continue from what it reports — do not restart from scratch. " +
  "If you were writing a large file or edit in one call, split it into smaller calls.";
// 첫 변경 전에 난 오류 — 확인할 변경이 없으니 이어서 하라고만 한다. 예전에는 침묵했고, 그런 세션은 산출 없이 끝났다
// (서버가 퇴화한 툴 호출을 오류로 끊은 세션 둘이 첫 편집 전이었다).
const ERROR_RESUME_FRESH =
  "The previous turn ended with a runtime error before you changed anything — the task is not done. " +
  "Continue it from where you were, without re-reading what you already read. " +
  "If you were writing a large file or edit in one call, split it into smaller calls.";
// 하드 finish-block 의 상한(실측): 퇴행 루프(툴 0, 같은 사설 반복)에 무제한
// 게이트가 물리면 차단 104회 × ~25s 로 캡을 태우고, 차단 프롬프트 자체가 ctx 를 91k 까지
// 밀어 올려 모델 창 초과 오류로 끝났다. 상한 뒤에는 빨간 채로 끝나게 둔다 — 그 행이 측정이다.
const FINISH_BLOCK_MAX = 8;
const SINGLE_CHECK_RE = /\bmake\s+(?:-\S+\s+)*check-(?!changed\b)[a-z][a-z-]*/;
const SINGLE_CHECKS_NOTE =
  "[checks] `make check-changed` already ran every check whose scope covers your changes, and it is green since your last edit. " +
  "Running the checks one by one adds nothing; the full set runs once after you hand the work off. Finish, or go back to an " +
  "unmet requirement.";
// 요구 규칙 점검(마감 1회): 테스트를 쓴 세션이 처음 깨끗하게 마감할 때 한 번 낸다. 실측(decks/harness-history):
// 게이트 초록인데 레퍼런스에서 떨어진 셀 넷이 전부 요구서가 고정한 규칙 하나를 자기 테스트가 단언하지 않은 경우였다
// (수요 > 0 조건, 기본 순서 대 명시 정렬, 쓰기의 트랜잭션, 값의 하한). 제품 코드가 그 규칙을 놓쳐도 잡을 단언이 없었다.
// 점검은 요구서를 다시 읽게 한다 — 경로를 짚지 않은 첫 판에서 모델은 자기 코드·테스트만 다시 읽고 "다 있다"고 끝냈고,
// 요구서가 고정한 기본값(`grounded: bool = False`)을 어긴 스키마가 그대로 남았다(decks/harness-history).
function deliverablesText(files: string[]): string {
  return `You are finishing, but the requirement document lists deliverables you have not changed yet: ${files.slice(0, 20).map((f) => `\`${f}\``).join(", ")}. ` +
    "Re-read what the document asks of each one and make that change (a test file listed there gets the tests it describes), verify it, " +
    "then finish. If one of them truly needs no change, say why in one line.";
}

function requirementAudit(docs: string[], reopened = false, kept: string[] = []): string {
  // 규칙마다 그 규칙만이 가르는 입력을 적게 한다 — 테스트 이름만 대고 그 규칙을 지워도 통과할 행으로 "덮었다" 한 셀이 있었다(decks/harness-history).
  // 점검은 통과한 작업 위에 단언만 더한다 — 초록 파일을 다시 쓰거나 제 셋업의 빨강을 쫓다 상한에 닿은 셀이 있었다(decks/harness-history).
  // 점검 도중 압축이 끼면 찾아 둔 어긋남이 요약에 실리지 않는다 — 다시 낼 때는 그것이 사라졌다고 말한다.
  // 끊기기 전에 더한 단언은 디스크에 남는다 — 그 파일을 먼저 읽고 남은 규칙만 보게 한다. 처음부터 다시 한 점검이 상한에 닿은 셀이 있었다(decks/harness-history).
  const files = kept.map((k) => `\`${k}\``).join(", ");
  const head = !reopened
    ? ""
    : kept.length
      ? `Your requirement audit was cut by a context compaction. What it already added is on disk in ${files}: read those test functions first and count every rule they assert as covered — do not add them again; audit only the rules none of them reaches. `
      : "Your requirement audit was cut by a context compaction, so whatever it found before the cut is gone from this context. Do it once more. ";
  const source = docs.length
    ? `Re-read ${docs.map((d) => `\`${d}\``).join(", ")} now — the document, not your code — and go through every rule it fixes`
    : "Go through every rule the request fixes";
  return head + "Before you finish, audit your tests against the requirement once. " + source +
    " row by row — every table row and list item that fixes a name, a signature, a column, a default, a condition or threshold, " +
    "an exclusion, an order and what overrides it, a boundary or an empty case. For each one, name the assertion that would fail " +
    "if the code dropped or inverted that rule, and the input only that rule decides — the seeded row the rule alone keeps out or " +
    "lets in (for a threshold, a row exactly at it), the call that omits the defaulted value. A test name with no such input does not " +
    "cover the rule: a test whose rows would pass with the rule deleted asserts nothing about it. Your tests must reach the code the way the document shows it — the public names and the exact call shapes it " +
    "writes out — not a shortcut that builds the row another way or opens the transaction for the code. Add the assertions that are " +
    "missing as new test functions beside the passing ones — edit, never rewrite a test file that passes — run them, fix the code where " +
    "they fail, and re-run the checks covering your changes. When an added assertion stays red, read the code against the document: " +
    "if the code breaks the rule, fix the code; if the code follows it, the assertion's own setup is wrong — fix that setup once, and " +
    "if it is still red, delete that one assertion and finish with the rest green. If every rule already has its assertion, say so " +
    "in one line and finish.";
}

export function registerDiscipline(pi: any): void {
  const logPath = process.env.STUCK_RESET_LOG || "";
  const log = (s: string) => { if (logPath) { try { appendFileSync(logPath, `[continuity] ${s}\n`); } catch {} } };

  let endGateSends = 0, lastTurnAt = Date.now();
  let mutatedEver = false;
  // 마감 게이트가 낼 이어가기 — turn_end 에서 정하고 session_stop 에서 낸다. kind 가 "error" 면 낼 때 예산을 쓴다
  // (omp 가 스스로 재시도해 session_stop 이 오지 않으면 예산을 쓰지 않는다).
  let owed: { kind: "error" | "gate"; text: string } | null = null;
  const persisted = loadPersisted();
  let lastGateAt = persisted.lastGateAt ?? 0, lastHarnessAt = persisted.lastHarnessAt ?? 0, lastNoticeAt = persisted.lastNoticeAt ?? 0, gateBlocks = 0, turnCount = 0;
  let lastMutationAt = 0;
  const unverified = new Set<string>();
  const srcWritten = new Set<string>();
  const testWritten = new Set<string>();
  const auditTests = new Set<string>();   // 점검이 열린 뒤 압축 전까지 쓴 테스트 — 다시 낼 때 넘긴다
  let auditCut = false, auditResumed = false;   // 점검 중 압축이 끼었는지, 그 뒤에도 테스트를 썼는지
  const noteAuditTest = (p: string) => {
    if (!auditOpen || !/(^|\/)tests?\//.test(p)) return;
    if (auditCut) auditResumed = true; else auditTests.add(p);
  };
  let audited = false, auditOpen = false, auditReopened = false, deliveredChecked = false, task = "", singleChecksAfterGreen = 0;
  let untouched: string[] = [];
  let redSig: string | null = null;
  let redCmdTk: Set<string> | null = null;
  log(`loaded discipline. endGate=${END_GATE_MAX} (context management belongs to omp)`);


  // 요구 규칙 점검이 짚을 요구서 — 과제 문구가 이름 붙인 .md(checkpoint 와 같은 판정).
  pi.on("before_agent_start", (event: any) => {
    try { if (!task && String(event?.prompt ?? "").trim()) task = String(event.prompt); } catch { /* 던지지 않는다 */ }
  });

  pi.on("tool_result", (event: any, _ctx: any) => {
    try {
      const content = contentText(event.content);
      if (event.isError && isPolicyBlock(content)) return;
      const f = failSig(content);
      // 서 있는 하네스 검사 경고 추적 — backend 스코프 verify 초록 위에서 종료한
      // 실측 셀(1738s)의 가짜완료 메커니즘. finish 시점에 lastGateAt 과 비교한다.
      if (/\[check-[a-z-]+\][^]{0,60}issue/.test(content)) { lastNoticeAt = Date.now(); savePersisted({ lastNoticeAt }); }
      if (/^bash/i.test(event.toolName)) {
        const cmdStr = norm(str(event.input)).slice(0, 300);
        const cmdTk = tokens(cmdStr);
        // pipefail 이 붙으면 파이프가 종료코드를 덮지 않는다 — 명령 라우팅 훅이 검증 파이프에 붙여 실행한다.
        const truncated = /\|\s*(?:tail|head|grep|sed|awk|wc)\b/.test(cmdStr) && !/\bpipefail\b/.test(cmdStr);
        const verified = !truncated && VERIFY_RE.test(cmdStr);
        const unit = !truncated && UNIT_RE.test(cmdStr);
        const harness = !truncated && isHarnessVerification(cmdStr);
        if (!event.isError) {
          for (const wp of shellWritePaths(cmdStr)) {
            (/(^|\/)tests?\//.test(wp) ? testWritten : srcWritten).add(wp);
            noteAuditTest(wp);
            unverified.add(wp); mutatedEver = true; lastMutationAt = Date.now();
          }
        }
        // 성공한 검증만 센다. 실패한 검증까지 밀면 마감 판정이 참이 되어 차단이 침묵한다
        // (실측: 마지막 게이트가 빨간 채 종료, 최종 루트 게이트 exit 2).
        if (verified && !event.isError && !f) {
          // 두 필요조건을 따로 센다 — 단위(테스트·lint·typecheck)와 하네스(check-changed / 루트 verify).
          if (unit) { lastGateAt = Date.now(); unverified.clear(); savePersisted({ lastGateAt }); }
          if (harness) { lastHarnessAt = Date.now(); savePersisted({ lastHarnessAt }); }
        }
        if (f) {
          // 시그니처 교체 = 다른 실패로 전진 중 — same-signature 시계를 절반만 남기고
          // 연장한다(총상한 RED_TOTAL_MS). 실측: gatefix-a2 에서 4개 시그니처가 12분간
          // 전진 중인데 컷이 원래 시계로 발화했다(실측 토의).
          redSig = f; redCmdTk = cmdTk; log(`red: ${f.slice(0, 100)}`);
        }
        if (!event.isError && (verified || (!truncated && redSig && redCmdTk && jaccard(cmdTk, redCmdTk) >= 0.5))) {
          if (f) { /* red run — not a clear */ } else {
          // 검증 명령의 성공은 가장 강한 초록 증거 — Jaccard 무관 clear.
          // 실측: 성공 셀에서 stale red 가 END-GATE 2발을 소진시켰다.
          if (redSig) log(verified ? "green — red cleared (verification success)" : "green — red cleared (same-command success)");
          redSig = null; redCmdTk = null;
          }
        }
      }
      // 초록 check-changed 뒤의 개별 검사 — 그 범위는 이미 돌았고 전수는 넘긴 뒤 한 번 돈다. 실측(decks/harness-history): 한 셀이
      // 초록 뒤 개별 백엔드 검사 타깃을 손으로 69회(약 10분) 돌려 전수 게이트를 재현했다. 두 번째부터 한 번만 말한다.
      if (/^bash/i.test(event.toolName) && !event.isError && !f && SINGLE_CHECK_RE.test(norm(str(event.input)))
          && lastHarnessAt >= lastMutationAt && lastHarnessAt > 0) {
        singleChecksAfterGreen++;
        if (singleChecksAfterGreen === 2) {
          log("SINGLE-CHECKS-AFTER-GREEN");
          return { content: [...(Array.isArray(event.content) ? event.content : []), { type: "text", text: SINGLE_CHECKS_NOTE }] };
        }
      }
      if (!f && !event.isError && isMutating(event.toolName)) {
        mutatedEver = true;
        const path = String(event.input?.path ?? "");
        if (path) {
          (/(^|\/)tests?\//.test(path) ? testWritten : srcWritten).add(path); unverified.add(path); lastMutationAt = Date.now();
          noteAuditTest(path);
        }
      }
    } catch (e) { log(`tool_result ERR ${String(e)}`); }
  });

  pi.on("turn_end", (e: any, ctx: any) => {
    try {
      turnCount++;
      owed = null;   // 이어진 턴이 있으면 직전 판정은 무효다
      const now = Date.now();
      const used = (() => { try { return ctx.getContextUsage?.()?.tokens ?? 0; } catch { return 0; } })();
      log(`turn dt=${((now - lastTurnAt) / 1000).toFixed(1)}s ctx=${used}`);   // 계측만 남긴다 — 컷은 omp 소관
      lastTurnAt = now;

      // 중단된 턴의 처리는 **중단 주체**에 따라 갈린다(실측으로 분리).
      //  - `aborted` = 사용자의 Esc. "끝냈다"가 아니므로 침묵한다 — 신호를 내면 방금 취소한
      //    작업을 다시 굴려서 Esc 가 먹지 않는 것처럼 보인다(사용자 보고 → 프루프 S1).
      //  - `error` = 런타임/제공자 오류. 여기서도 침묵했더니 **작업이 미완인 채 세션이 조용히
      //    끝났다**: 벤치 셀 하나가 18/26 산출물·게이트 빨강 상태에서 32분 만에 종료했고
      //    (캡의 1/3), 마감 개입은 0이었다. 사용자가 멈춘 것이 아니므로 마감 게이트는 살아
      //    있어야 한다 — 오류로 끊긴 턴은 재개를 요청한다(한도는 END_GATE_MAX 를 공유).
      //    요청은 여기서 보내지 않고 `session_stop` 에서 낸다: 재시도 없이 끝나는 오류 턴은 루프가 곧바로 닫혀
      //    이 시점의 sendUserMessage(스트리밍 중이라 steer 큐로 간다)가 버려졌다 — 실측: 출력 상한까지 퇴화한
      //    툴 호출로 서버가 500 을 돌린 세션 다섯 개(과제 셋)가 미완인 채 끝났고, 그중 하나는 RESUME 를 보낸 기록이 남아 있었다.
      //    omp 가 스스로 재시도하는 오류라면 session_stop 이 오지 않고 다음 턴이 정상으로 끝나며 빚이 지워진다.
      const stopReason = String(e.message?.stopReason ?? e.stopReason ?? "");
      if (stopReason === "aborted") { log("turn interrupted (aborted, 사용자) — 신호 없음"); return; }
      if (stopReason === "error") {
        if (endGateSends < END_GATE_MAX) {
          owed = { kind: "error", text: mutatedEver ? ERROR_RESUME : ERROR_RESUME_FRESH };
          log("turn interrupted (error) — 재개 요청 대기(session_stop)");
        } else {
          log("turn interrupted (error) — 예산 소진, 신호 없음");
        }
        return;
      }

      const prose = !(e.toolResults && e.toolResults.length);
      if (prose && endGateSends < END_GATE_MAX) {
        // 끊긴 점검은 압축 뒤 아무 테스트도 쓰지 않고 마감할 때만 다시 낸다 — 압축 뒤에도 단언을 더하고 마감한 셀에
        // 점검 전체를 다시 내자 처음부터 규칙을 훑다 상한에 닿았다(decks/harness-history).
        if (auditOpen && auditCut && !auditReopened) {
          if (auditResumed) log("AUDIT resumed after the cut — not reopened");
          else { auditReopened = true; audited = false; log("AUDIT-REOPEN (cut, nothing written after)"); }
        }
        const reopenedAudit = auditReopened && !audited;
        auditOpen = false;   // 마감 하나가 점검을 닫는다 — 그 뒤의 압축은 점검을 끊지 않는다
        if (redSig) {
          endGateSends++;
          owed = { kind: "gate", text: `You just finished your answer, but the last observed verification result was failing:\n${redSig.slice(0, 300)}\nRe-run the verification to confirm it actually passes, and finish the remaining failures if any are left.` };
          log(`END-GATE re-drive #${endGateSends}`);
        } else if (gateBlocks >= FINISH_BLOCK_MAX) {
          log(`FINISH-RELEASE (block cap ${FINISH_BLOCK_MAX} reached — ending red is the measurement)`);
        } else if (mutatedEver && (lastGateAt < lastMutationAt || lastHarnessAt < lastMutationAt || (lastNoticeAt > 0 && lastNoticeAt > lastGateAt))) {
          // 하드 finish-block(무제한·멱등): 널 블록에서 검증 무실행 종료가 finish-check ×2 를
          // 통과했다(부검 실측). 완료 정의 "변경 뒤 성공한 검증"을 기계로 집행한다.
          // 무엇을 검증할지는 변경 단위가 정한다 — 단위 테스트·lint·typecheck·해당 check-* 면 된다.
          // post 훅 자동 실행은 `.omp/config.yml` 의 `disabledExtensions` 로 꺼져 있고(실측 `make hook-report`:
          // 변이 도구 호출 1건당 3.8초, 세션당 ~570초), 52개 검사 전수는 작업을 넘긴 뒤 루트 `make verify` 가 돈다.
          const noticeStanding = lastNoticeAt > 0 && lastNoticeAt > lastGateAt;
          gateBlocks++;
          const unitMissing = lastGateAt < lastMutationAt;
          const why = noticeStanding
            ? "a harness check notice was raised after your last successful verification"
            : unitMissing ? "nothing has verified your last change"
            : "your tests passed, yet no harness check has covered your last change";
          let bmsg = unitMissing || noticeStanding
            ? `You are finishing, but ${why}. Run the tests, lint or typecheck that cover what you changed (e.g. \`make lint\`, \`make typecheck\`, the affected pytest files, and \`make check-changed\` for the harness checks that cover your changed files), address what they or a standing system-notice report, and only then finish. The full root \`make verify\` runs once after you hand the work off — do not run it here.`
            : `You are finishing, but ${why}. Run \`make check-changed\` — it runs exactly the check-* rules whose scope covers the files you changed (contracts, naming, wiring, orphaned code); tests, lint and typecheck alone do not finish. Address what it reports, and only then finish. Do not run the full root \`make verify\` here — it runs once after you hand the work off.`;
          // 잘린 검증은 세지 않는다 — 한 셀에서 bash 62회 중 59회가 `| tail` 이었고, 초록 실행을 못 본 게이트가 8번 막는 동안
          // 모델은 같은 `| tail` 명령을 되풀이해 ~21턴을 썼다. 왜 안 세는지를 메시지가 말해야 다음 실행이 달라진다.
          if (unitMissing) bmsg += " If you ran the verification but piped it into tail/head/grep, it was not counted — the pipe hides the exit status; run it again untruncated.";
          if (gateBlocks >= 3) bmsg += unitMissing ? ` The single next action is exactly: run the tests covering the files you changed` : ` The single next action is exactly: run \`make check-changed\``;
          owed = { kind: "gate", text: bmsg };
          log(`FINISH-BLOCK #${gateBlocks}`);
        } else if (!deliveredChecked && (deliveredChecked = true) && (untouched = untouchedDeliverables(task, process.cwd())).length > 0) {
          // 요구서가 산출물로 적은 파일 중 손대지 않은 것이 남은 마감 — 한 번 짚는다. 측정(decks/harness-history): 레퍼런스가 채점하는
          // 테스트 파일을 통째로 건너뛴 셀 5/110(에이전트 역할 4), 그 목록은 리셋 요약에만 있어 리셋 없이 끝난 셀은 못 봤다.
          owed = { kind: "gate", text: deliverablesText(untouched) };
          log(`DELIVERABLES-UNTOUCHED ${untouched.length}`);
        } else if (!audited && testWritten.size > 0) {
          audited = true; auditOpen = true;
          owed = { kind: "gate", text: requirementAudit(requirementDocFiles(task, process.cwd()).map((d) => relative(process.cwd(), d.path)), reopenedAudit, [...auditTests].map((t) => relative(process.cwd(), resolve(process.cwd(), t)))) };
          log(reopenedAudit ? "REQUIREMENT-AUDIT (reopened)" : "REQUIREMENT-AUDIT");
        }
      }
    } catch (e2) { log(`turn_end ERR ${String(e2)}`); }
  });


  // 마감 게이트의 이어가기는 omp 가 정착(settle)하며 부르는 공식 경로로 낸다. turn_end 의 sendUserMessage 는
  // 비동기로 steer 큐에 들어가 루프가 먼저 닫히면 버려진다 — 실측: 최근 셀 열 개(과제 여섯)에서 FINISH-BLOCK 이
  // 로그에만 남고 세션 기록에는 없이 그대로 끝났고(한 셀은 FAIL 22 · 캡 150분 중 29분), 서버 500 으로 끊긴 세션
  // 다섯 개(과제 셋)는 오류 재개가 같은 식으로 버려졌다. 가짜 서버 재현에서 session_stop 이어가기는 매번 다음 요청을 냈다.
  // 점검이 열린 채 압축되면 한 번 다시 낸다. 측정(decks/harness-history): 점검 중에 요구서의 기본값 어긋남을
  // 짚은 직후 압축이 점검 전 메모로 요약했고, 깨어난 모델은 초록 검사를 보고 고치지 않은 채 마감했다.
  pi.on("session_compact", () => {
    try {
      if (auditOpen && !auditReopened && !auditCut) { auditCut = true; log("AUDIT-CUT (compacted mid-audit)"); }
    } catch { /* 던지지 않는다 */ }
  });

  pi.on("session_stop", () => {
    if (!owed) return undefined;
    const { kind, text } = owed;
    owed = null;
    if (kind === "error") { endGateSends++; log(`turn interrupted (error) — RESUME #${endGateSends}`); }
    else log("finish gate — continuation delivered (session_stop)");
    return { continue: true, additionalContext: text };
  });

  pi.on("agent_end", (e: any) => {
    log(`agent_end msgs=${(e.messages||[]).length} endGate=${endGateSends} red=${redSig ? "YES" : "no"}`);
  });
}

// ---- helpers (details after the entry point — check-code-layout) ----
// 프롬프트 간 상태(실측): 인터랙티브에서 프롬프트 하나 = omp 프로세스 하나라
// lastGateAt·브리핑 여부가 매 프롬프트 초기화됐다. 4프롬프트 세션에서 p2·p3 이 게이트를 15회
// 돌았는데 p4 가 "이 세션은 풀 검증을 한 번도 안 돌렸다"며 다시 막았다. 벤치 러너는 셀마다
// .omp/state 를 지우므로 셀은 영향을 받지 않는다.
const STATE_DIR = ".omp/state";
const STATE_FILE = `${STATE_DIR}/discipline.json`;
type Persisted = { briefedAt?: number; lastGateAt?: number; lastHarnessAt?: number; lastNoticeAt?: number };
function loadPersisted(): Persisted {
  try { return JSON.parse(readFileSync(STATE_FILE, "utf-8")) as Persisted; } catch { return {}; }
}
function savePersisted(patch: Persisted): void {
  try {
    const cur = loadPersisted();
    const next: Persisted = {
      briefedAt: Math.max(cur.briefedAt ?? 0, patch.briefedAt ?? 0) || undefined,
      lastGateAt: Math.max(cur.lastGateAt ?? 0, patch.lastGateAt ?? 0) || undefined,
      lastHarnessAt: Math.max(cur.lastHarnessAt ?? 0, patch.lastHarnessAt ?? 0) || undefined,
      lastNoticeAt: Math.max(cur.lastNoticeAt ?? 0, patch.lastNoticeAt ?? 0) || undefined,
    };
    mkdirSync(STATE_DIR, { recursive: true });
    writeFileSync(STATE_FILE, JSON.stringify(next));
  } catch { /* 훅·확장은 절대 던지지 않는다 */ }
}

// 셸로 만든 파일도 변경이다 — 이 모델은 edit/write 대신 `cat > path <<'EOF'` 를 쓴다(실측: 한
// 프롬프트에서 11회). 집계에서 빠지면 변경 규모 기반 신호가 전부 어긋난다.
const SHELL_WRITE_RE = /(?:>>?|\btee\b\s+(?:-a\s+)?)\s*(["']?)([\w./@-]+\.[A-Za-z0-9]+)\1/g;
function shellWritePaths(cmd: string): string[] {
  const out: string[] = [];
  for (const m of cmd.matchAll(SHELL_WRITE_RE)) {
    const q = m[2];
    if (!q || /^\/dev\//.test(q) || /^\/tmp\//.test(q)) continue;
    out.push(q.replace(/^\.\//, ""));
  }
  return out;
}
const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const str = (x: any) => (typeof x === "string" ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })());
const contentText = (c: any): string => Array.isArray(c) ? c.map((x: any) => (x && typeof x.text === "string") ? x.text : "").join("\n") : (typeof c === "string" ? c : str(c));
const tokens = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9_]+/g) ?? []);
function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0; for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}
function failSig(content: string): string | null {
  const fails = (content.match(/^\s*(FAIL|ERROR|FAILED|Traceback|AssertionError)[:\s].*$/gim) ?? []).map(norm).sort();
  return fails.length ? fails.join(" | ") : null;
}
function isPolicyBlock(content: string): boolean {
  return /\bBlocked\b|use the .*? tool instead|instead of (cat|head|tail|grep|ls|sed|awk)|not (allowed|permitted)|requires approval|use `?(read|edit|write|grep)`? (tool )?instead/i.test(content);
}
function isMutating(toolName: string): boolean {
  return /^(write|edit|create|apply_patch|str_replace|bash|notebook)/i.test(toolName);
}

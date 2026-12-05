/**
 * Checkpoint — the model writes its own handoff note, and the next compaction is that note.
 *
 * 측정(decks/harness-history §10): 세션 시간의 39% 는 평균 75~81k 컨텍스트가 디코드를 늦춘 몫, 36% 는 툴 출력을
 * 다시 프리필한 몫이었다. omp 의 압축은 작업 도중 ~112k 에서 요약 모델이 정리했고, 요약은 이어 갈 작업을 모르는
 * 자리에서 잘렸다. 여기서는 todo 항목 하나를 끝낸 자리에서 모델가 `progress_note` 로 인계 메모를 쓰고, 다음 압축이
 * LLM 요약 대신 그 메모(+ 원래 과제 원문 + 실제로 바뀐 파일 목록)를 요약으로 쓴다. 요약 호출이 없고, 리셋은 작업의
 * 이음매에서만 일어난다.
 *
 * 압축 시점은 omp 의 임계(`compaction.thresholdPercent`)가 정한다. 그 임계에서 메모가 없으면 압축을 미루고,
 * HOLD_CEILING 을 넘으면 omp 의 기본 경로에 맡긴다 — 이 확장은 컨텍스트를 직접 자르지 않는다.
 *
 * 산출물 대조: 과제가 가리키는 요구 문서의 Deliverables(산출물) 절에서 백틱 경로를 뽑아, 리셋 요약에 "아직 안 바뀐 산출물"과
 * "산출물 밖에서 바뀐 app/·src/ 파일"을 싣는다. 요구 문서나 그 절이 없으면 침묵한다. 편집마다 붙이던 `[scope]` 알림은 걷어냈다
 * (decks/harness-history: 발화의 대부분이 정답 작업도 고친 형제 등록 파일이었고, 그 알림을 따른 되돌림에 이득 근거가 없었다). 요약의 두 줄은 리셋 시점의 작업 트리 변경(HEAD 와의 diff +
 * 추적 안 된 파일)으로 대조한다 — 도구 로그는 `make migrate-gen` 이 만든 리비전을 모르고(리셋마다 "안 바뀜" 오탐), 되돌린
 * 파일을 잊지 않는다(지운 테스트가 "바뀜" 으로 남아 산출물 누락을 두 리셋 동안 못 봤다).
 *
 * 이름 대조: 요구 문서가 글자로 고정한 함수·메서드·클래스 이름을 뽑아 트리가 아는 이름(`def`/`class`/할당·import·문자열)과 대조하고,
 * 어디에도 없는 이름만 리셋 요약에 한 줄로 싣는다. 측정(decks/harness-history): 정답을 놓친 세션들의 결함은 전부 문서가 고정한 이름·
 * 시그니처·타입이었고, 문서가 요약에 원문으로 실려 있어도 형제 파일·자기 테스트·검사 처방이 이겼다(고정 이름의 메서드를 `_` 로
 * 개명, 고정 인자를 삭제). 사람 말("문서가 이긴다")로는 안 닿는 부류라 기계 대조로 돌려준다. 정의가 있으면 침묵한다.
 *
 * 리셋이 지운 형제: 리셋 뒤 새 파일의 첫 write 를, 같은 층(`backend/app/<층>/`·`backend/tests/<층>/`·`frontend/src/<층>/`)에서 리셋 전에
 * 읽은 파일이 있는데 리셋 뒤로는 그 층을 읽지 않았으면 한 번 붙잡아 그 형제를 이름 붙여 돌려보낸다. 측정(decks/harness-history):
 * 그렇게 쓴 파일은 층마다 뒤 이은 수정이 더 많았고(app 5.8회 대 3.5회, tests 7.6회 대 3.7회), 원장 서비스를 형제 모양 없이 손으로 짠
 * 첫 write 6건은 전부 이 경우였다(형제를 다시 읽고 쓴 26건은 0건). 붙잡힌 write 의 생성은 중앙값 14초다. 층마다 리셋당 한 번만
 * 붙잡고, 같은 write 를 다시 보내면 통과한다.
 *
 * 메모 없는 방식(`CHECKPOINT_NOTE=off`): 메모를 청하지도 기다리지도 않는다 — 권유가 없고 압축을 미루지 않으며, omp 의 임계에서 곧바로
 * 하네스가 아는 것(과제 원문·요구 문서·바뀐 파일·검증·산출물·이름 대조)만으로 요약을 낸다. 측정(decks/harness-history): 메모 턴이
 * 벽시계의 4~8% 이고 메모는 요약 17~19k 자 중 2.8~6.5k 자뿐인데, 메모가 리셋 뒤 다시 읽기를 줄이는지는 견줄 대조가 없었다. 툴은
 * 두 방식 모두 등록하고(툴 목록이 같아야 견줄 수 있다), 모델이 스스로 쓴 메모는 그대로 싣는다. 등록할 때 한 번 읽는다.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { relative, resolve } from "node:path";
// @ts-expect-error — Node builtin, not project-compiled
import { spawnSync } from "node:child_process";
import { changedFiles } from "../../hooks/lib/hook-changed-checks.ts";

const NUDGE_AT = 0.35;      // todo 항목을 끝낸 자리에서 이 비율을 넘었으면 checkpoint 를 권한다
// 리셋 직후 컨텍스트(시스템 프롬프트·툴·작업 원문·메모)가 이미 ~22–30% 다. 절대 비율만 보면 리셋 바로 다음 이음매에서 또 권해
// 리셋이 4분 간격으로 돌았고(세션 32개: 317회, 생성 시간의 21% 가 리셋 뒤 다시 읽기), 그래서 리셋 직후 사용률에 이만큼을 더한다.
const NUDGE_GAIN = 0.15;
const HOLD_CEILING = 0.8;   // 메모 없이 압축을 미루는 상한 — 넘으면 omp 기본 압축
const NUDGE_MAX = 3;        // 연속으로 무시된 권유의 상한 — 메모를 쓰면 다시 센다(권유는 턴 하나를 쓴다)
const HOLD_STEP = 0.1;      // 압축을 미루는 중 권유를 다시 보내는 사용률 간격 — todo 를 안 쓰는 세션의 길
// todo 에 메모 항목을 심던 장치는 걷어냈다 — 심은 항목을 거쳐 쓰인 메모가 363개 중 3개뿐이었다(decks/harness-history).
// 이음매 권유와 압축 보류 중 권유는 그대로다. 모델이 스스로 만든 메모 항목을 끝냈다고 표시하면 여전히 바로 짚는다.
const STATE_DIR = ".omp/state";
const NOTE_FILE = `${STATE_DIR}/checkpoint.md`;

export interface Note {
  at: number;
  done: string[];
  changed_files: string[];
  decisions: string[];
  contracts: string[];
  remaining: string[];
  next: string;
  red: string[];
}

export function registerCheckpoint(pi: any): void {
  const logPath = process.env.STUCK_RESET_LOG || "";
  const log = (s: string) => { if (logPath) { try { appendFileSync(logPath, `[checkpoint] ${s}\n`); } catch {} } };
  const T = pi.typebox.Type;
  const cwd = process.cwd();
  // 메모 없는 방식 — `off` 일 때만. 그 밖의 값과 미설정은 메모를 청하고 기다리는 기본 방식이다.
  const noteFree = process.env.CHECKPOINT_NOTE === "off";

  const written = new Set<string>();        // 세션에서 실제로 바뀐 파일(도구 결과 기준)
  const writtenSinceNote = new Set<string>();
  const notes: Note[] = [];
  let fresh = false;                         // 마지막 압축 이후에 쓴 메모가 있는가
  // 리셋 직후 아무 일도 하기 전에 쓴 메모는 요약을 되풀이할 뿐이다 — 그 메모로 다음 리셋을 하면 그 사이 관찰이 사라진다
  // (실측: 리셋 0.5분 뒤 메모, 6분 뒤 그 메모로 다시 리셋). 리셋 뒤 명령·편집이 하나라도 있어야 새 메모로 친다.
  let resets = 0, workSinceReset = false;
  // 순서 비교는 벽시계가 아니라 사건 번호로 한다 — 같은 밀리초 안의 사건이 같은 값을 받으면 `>` 비교가 침묵한다.
  let clock = 0;
  const tick = (): number => ++clock;
  let todoDoneAt = 0, nudgedAt = 0, nudges = 0;
  let holdWants = 0, holdNudgedAt = 0;      // 미루는 중의 권유: 요청된 사용률, 마지막으로 권한 사용률
  let heldWhileReading = false;   // 첫 쓰기 전에 압축을 미룬 적이 있고, 그 뒤 첫 쓰기를 아직 지나지 않았다
  let noteItemDoneAt = 0, noteAt = 0;       // 메모 항목(모델이 만든 것)을 끝냈다고 표시한 시각, 마지막 메모 시각
  let base = -1;                             // 마지막 리셋(또는 시작) 직후의 사용률 — 첫 turn_end 에서 잰다
  // 리셋을 넘어 이어 줄 마지막 검증 결과 — 메모는 모델이 쓰지만, 무엇이 빨간지는 도구 결과가 안다(압축 직후 "초록이었다"는
  // 기억으로 마감을 주장한 세션이 있었다).
  let lastGate: { command: string; ok: boolean; lines: string[]; at: number } | null = null;
  let lastUnit: { command: string; ok: boolean; at: number; lines: string[] } | null = null;
  // 과제 원문(첫 프롬프트) — 요약이 요구 문서를 찾는 출발점이다.
  let task = "";
  // 리셋이 지운 형제 읽기 — 층별로 리셋 전에 읽은 파일과 리셋 뒤(또는 시작부터) 읽은 파일. 붙잡기는 층마다 리셋당 한 번.
  const readBefore = new Map<string, string[]>();
  const readNow = new Map<string, string[]>();
  const heldTrees = new Set<string>();
  const noteRead = (into: Map<string, string[]>, file: string): void => {
    const tree = treeOf(file);
    if (tree) into.set(tree, [...(into.get(tree) ?? []).filter((p) => p !== file), file]);
  };
  // 리셋 뒤에도 남는 구간(firstKeptEntryId 부터)의 읽기는 아직 보이므로 지운 쪽으로 넘기지 않는다.
  const forgetReads = (entries: any[], firstKeptId: string): void => {
    for (const files of readNow.values()) for (const f of files) noteRead(readBefore, f);
    readNow.clear(); heldTrees.clear();
    for (const f of keptReads(entries, firstKeptId)) noteRead(readNow, norm(cwd, f));
  };

  pi.registerTool({
    // 이름은 OMP 내장 탐색 checkpoint/rewind 와 겹치면 안 된다 — 겹치면 OMP 가 이 툴 호출을 탐색 checkpoint 로 읽고
    // "MUST `rewind`" 알림을 주입해, 없는 rewind 를 찾다 세션이 끝까지 돈다.
    name: "progress_note",
    label: "Progress note",
    loadMode: "essential",
    description:
      "Save a handoff note after finishing a todo item. The next context reset replaces your history with the task, " +
      "this note and the list of files changed — so write what you would need to continue cold: what is done, which " +
      "files changed, the decisions and contracts you learned (from rules, checks, sibling code), what remains, the single " +
      "next step, and which verifications are still red. Done items add up across notes (list only the new ones); every other field of a later note replaces this one's.",
    parameters: T.Object({
      done: T.Array(T.String(), { description: "Items finished since your last note, one per entry — earlier notes' items are carried for you" }),
      changed_files: T.Optional(T.Array(T.String(), { description: "Files you created or edited (the harness adds any you leave out)" })),
      decisions: T.Optional(T.Array(T.String(), { description: "Design decisions you made that later steps must keep" })),
      contracts: T.Optional(T.Array(T.String(), { description: "Rules/check requirements you learned that still apply (e.g. 'every agent route needs CurrentUserDep')" })),
      remaining: T.Optional(T.Array(T.String(), { description: "Todo items still open" })),
      next: T.String({ description: "The single next action" }),
      red: T.Optional(T.Array(T.String(), { description: "Verifications still failing, with the failing test or check name" })),
    }),
    async execute(_id: string, raw: Partial<Omit<Note, "at">>) {
      // 빠진 목록은 거절하지 않고 채운다 — 바뀐 파일은 하네스가 도구 결과로 이미 안다. 실측(세션 58개): 메모 633회 중
      // 45% 가 거절됐고 그중 237회가 "changed_files 에 빠진 파일", 나머지 다수가 빈 목록 필드 누락이었다 — 거절마다
      // 메모 전체(가장 비싼 턴)를 다시 썼다.
      const given = lines(raw.changed_files).map((c) => norm(cwd, c));
      const params: Omit<Note, "at"> = {
        done: lines(raw.done), next: String(raw.next ?? ""),
        changed_files: [...new Set([...given, ...written])],
        decisions: lines(raw.decisions), contracts: lines(raw.contracts), remaining: lines(raw.remaining), red: lines(raw.red),
      };
      if (!params.next.trim() || params.done.length === 0) {
        return reply("A checkpoint needs at least one finished item in `done` and a concrete `next`.", true);
      }
      const note: Note = { at: Date.now(), ...params };
      noteAt = tick();
      notes.push(note);
      fresh = resets === 0 || workSinceReset;
      nudges = 0;
      writtenSinceNote.clear();
      try { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(NOTE_FILE, renderNote(note)); } catch {}
      log(`saved note #${notes.length} done=${note.done.length} files=${note.changed_files.length}`);
      return reply(`Checkpoint saved. Continue with: ${note.next}`, false);
    },
  });

  pi.on("before_agent_start", (event: { prompt?: string }) => {
    try { if (!task && String(event?.prompt ?? "").trim()) task = String(event.prompt).trim(); } catch { /* 던지지 않는다 */ }
  });

  const recordVerification = (command: string, text: string, ok: boolean): void => {
    if (/\bcheck-changed\b/.test(command)) {
      lastGate = { command, ok, at: tick(), lines: [...new Set(text.split("\n").map((l) => l.trim()).filter((l) => GATE_LINE.test(l)))].slice(0, GATE_LINES) };
    } else if (/\btest-fast\b|\bpytest\b|\bmake\b[^|;&]*\b(?:lint|typecheck)\b/.test(command)) {
      lastUnit = { command: intentOf(command), ok, at: tick(), lines: ok ? [] : failureLines(text) };
    }
  };

  pi.on("tool_result", (event: any) => {
    try {
      const name = String(event.toolName ?? "");
      if (name === "bash" || ((name === "write" || name === "edit") && !event.isError)) workSinceReset = true;
      if (event.isError) { if (name === "bash") recordVerification(String(event.input?.command ?? ""), contentText(event.content), false); return; }
      if (name === "todo" && String(event.input?.op ?? "") === "done") {
        todoDoneAt = tick();
        if (String(event.input?.task ?? "").includes("progress_note")) noteItemDoneAt = todoDoneAt;
      }
      if (name === "bash") recordVerification(String(event.input?.command ?? ""), contentText(event.content), !event.isError);
      if (name === "read" && readPath(event.input)) noteRead(readNow, norm(cwd, readPath(event.input)));
      if (name === "write" || name === "edit") {
        const path = String(event.input?.path ?? "").replace(/#[0-9A-Fa-f]{4}$/, "");
        const raw = path || (/^\[([^\]#]+)#/.exec(String(event.input?.input ?? ""))?.[1] ?? "");
        if (raw) {
          const f = norm(cwd, raw);
          written.add(f); writtenSinceNote.add(f);
        }
      }
      return undefined;
    } catch (e) { log(`tool_result ERR ${String(e)}`); return undefined; }
  });

  pi.on("tool_call", (event: { toolName?: string; input?: Record<string, unknown> }) => {
    try {
      if (String(event.toolName ?? "") !== "write" || !event.input?.path) return undefined;
      const file = norm(cwd, String(event.input.path));
      const tree = treeOf(file);
      if (!tree || readNow.has(tree) || heldTrees.has(tree) || existsSync(resolve(cwd, file))) return undefined;
      // 패키지 색인과 몇 줄짜리 파일은 따를 모양이 없다 — 그런 파일에 한 번뿐인 붙잡기를 쓰면 뒤따르는 본 파일이 그냥 지나간다.
      if (INDEX_FILE.test(file) || String(event.input.content ?? "").split("\n").filter((l) => l.trim()).length < BARE_LINES) return undefined;
      const lost = lostSiblings(file, (readBefore.get(tree) ?? []).filter((p) => p !== file && !written.has(p) && !INDEX_FILE.test(p)));
      if (!lost.length) return undefined;
      heldTrees.add(tree);
      log(`HOLD blind write ${file} (read before the reset: ${lost.join(", ")})`);
      return {
        block: true,
        reason:
          `The context was reset after you last read a file under \`${tree}/\`, and what you read there went with it. ` +
          `Read the sibling this file follows again, then write it — read before the reset: ${lost.map((p) => `\`${p}\``).join(", ")}. ` +
          "A new file written from memory of a sibling's shape is the one that gets rewritten later. " +
          "This write is held once: after the read, or if none of these is its sibling, send it again.",
      };
    } catch (e) { log(`tool_call ERR ${String(e)}`); return undefined; }
  });

  pi.on("turn_end", (_e: any, ctx: any) => {
    try {
      // 첫 쓰기 전(읽기 단계)에는 권유하지 않는다 — 메모에 남길 진척이 없고, 그 자리의 리셋은 같은 읽기를 되풀이하게 했다.
      const u = usage(ctx);
      if (base < 0 && u > 0) { base = u; log(`baseline ${Math.round(u * 100)}%`); }
      if (noteFree || fresh || nudges >= NUDGE_MAX || written.size === 0) return;
      // 읽기 단계에서 미뤄 둔 압축은 첫 쓰기 자리에서 바로 메모를 청하지 않는다 — 그 자리는 이음매의 반대다. 측정(decks/harness-history):
      // 읽기로 임계를 넘긴 두 세션이 첫 편집 직후 메모를 쓰고 리셋됐고, 방금 읽은 파일을 7~9턴 다시 읽은 뒤 같은 설계를 다시 풀었다.
      // 첫 쓰기 때의 사용률을 권유 기준으로 삼아, 거기서 HOLD_STEP 만큼 더 차야 청한다.
      if (heldWhileReading) {
        heldWhileReading = false;
        holdNudgedAt = Math.max(holdWants, u);
        log(`first write at ${Math.round(u * 100)}% — note deferred by ${HOLD_STEP * 100} points`);
        return;
      }
      // 두 길: todo 항목을 끝낸 자리(이음매), 또는 압축이 메모를 기다리며 미뤄지는 중(todo 를 안 쓰는 세션).
      // 심어 둔 메모 항목을 끝냈다고 표시했는데 메모가 없으면 사용률과 무관하게 바로 짚는다.
      const skippedNote = noteItemDoneAt > noteAt && noteItemDoneAt > nudgedAt;
      const atSeam = skippedNote || (todoDoneAt > nudgedAt && u >= Math.max(NUDGE_AT, base + NUDGE_GAIN));
      const holding = holdWants > 0 && holdWants >= holdNudgedAt + HOLD_STEP;
      if (!atSeam && !holding) return;
      nudgedAt = tick(); nudges++;
      if (holding) holdNudgedAt = holdWants;
      pi.sendUserMessage(
        `${skippedNote ? "You marked the progress_note item done without writing the note. The" : atSeam ? "You finished a todo item and the" : "The"} context is ${Math.round(u * 100)}% full. Call \`progress_note\` now with ` +
        "everything you would need to continue cold — the context is cleared at the next reset and only the task, " +
        "your note and the changed-file list remain. Then go on with the next step.",
      );
      log(`NUDGE #${nudges} at ${Math.round(u * 100)}% (${atSeam ? "todo seam" : "compaction held"})`);
    } catch (e) { log(`turn_end ERR ${String(e)}`); }
  });

  pi.on("session_before_compact", (event: any, ctx: any) => {
    try {
      const prep = event.preparation;
      // 메모 없는 방식은 쓰기가 시작된 뒤로는 미루지도 omp 기본 요약에 넘기지도 않는다 — 사용률을 못 읽어도(0) 임계에서 바로 요약을 낸다.
      // 읽기 단계만은 두 방식이 같다: 첫 쓰기 전의 리셋은 같은 읽기를 되풀이하게 한다(측정, decks/harness-history — 메모 없는 방식의
      // 첫 세션도 읽는 도중 61k 에서 지워져 읽은 것을 전부 다시 읽었다). 그래서 쓰기 전에는 상한까지 미룬다.
      if (noteFree && written.size === 0) {
        const u = usage(ctx);
        if (u > 0 && u < HOLD_CEILING) { log(`HOLD compaction at ${Math.round(u * 100)}% (reading, note-free)`); return { cancel: true }; }
      }
      if (!fresh && !noteFree) {
        const u = usage(ctx);
        if (u > 0 && u < HOLD_CEILING) {
          holdWants = u;
          if (written.size === 0) heldWhileReading = true;
          log(`HOLD compaction at ${Math.round(u * 100)}% (no fresh note)`);
          return { cancel: true };
        }
        log(`no note — omp default compaction at ${Math.round(u * 100)}%`);
        forgetReads(event.branchEntries, prep?.firstKeptEntryId);
        return undefined;
      }
      const taskNow = taskText(event.branchEntries);
      const docs = requirementDocFiles(taskNow, cwd);
      for (const d of docs) if (d.text.length > DOC_CAP) log(`requirement doc over the quote cap: ${d.path} ${d.text.length} chars, quoted ${quoteOf(d.text).length}`);
      // 산출물·이름 대조는 리셋 시점의 실제 변경으로 — git 이 없을 때만 도구 로그로 물러난다.
      const changed = changedFiles(cwd) ?? [...written];
      const summary = renderSummary(taskNow, notes, [...written], [...writtenSinceNote], verificationState(lastGate, lastUnit, clock),
        renderDocs(docs), deliverableState(deliverablesOf(docs), changed), namesState(fixedNamesOf(docs), definedNames(cwd)));
      fresh = false; holdWants = 0; holdNudgedAt = 0; base = -1; resets++; workSinceReset = false;
      forgetReads(event.branchEntries, prep.firstKeptEntryId);
      log(noteFree
        ? `COMPACT note-free at ${Math.round(usage(ctx) * 100)}% (${notes.length ? `own note #${notes.length}` : "no note"}, ${prep.tokensBefore} tokens before)`
        : `COMPACT from note #${notes.length} (${prep.tokensBefore} tokens before)`);
      return { compaction: { summary, firstKeptEntryId: prep.firstKeptEntryId, tokensBefore: prep.tokensBefore } };
    } catch (e) { log(`before_compact ERR ${String(e)}`); return undefined; }
  });

  log(`loaded checkpoint. nudgeAt=${NUDGE_AT} holdCeiling=${HOLD_CEILING} note=${noteFree ? "off" : "on"}`);
}

// ---- helpers (details after the entry point — check-code-layout) ----
function reply(text: string, isError: boolean) {
  return { content: [{ type: "text", text }], isError, details: {} };
}

/** 셸 래퍼(라우팅의 버퍼링·cd·절대 경로)를 벗긴, 모델이 뜻한 검증 명령 — 래퍼째 자르면 테스트 대상이 잘려 나간다. */
export function intentOf(command: string): string {
  const m = /\bmake\s+(?:-C\s+(\S+)\s+)?(test-fast|test|lint|typecheck|fix)\b((?:\s+[a-z]+=(?:"[^"]*"|'[^']*'|\S+))*)/.exec(command);
  if (!m) return command.slice(0, 200);
  const dir = m[1] ? ` -C ${m[1].replace(/^.*\/(backend|frontend)$/, "$1")}` : "";
  return `make${dir} ${m[2]}${m[3]}`.slice(0, 300);
}

/** 빨간 단위 검증에서 무엇이 빨간지 말하는 줄(실패 테스트 id·단언·타입/린트 오류)만. */
export function failureLines(text: string): string[] {
  const pick = text.split("\n").map((l) => l.trim()).filter((l) =>
    /^FAILED\s|^ERROR\s+tests?\/|^E\s{2,}\S|\s-\s+error[\s:]|^[A-Z]+\d{3,4}\s|^\S+:\d+:\d+: [A-Z]+\d+|error TS\d+/.test(l));
  return [...new Set(pick)].slice(0, 8).map((l) => (l.length > 220 ? `${l.slice(0, 220)}…` : l));
}

function contentText(content: unknown): string {
  if (!Array.isArray(content)) return String(content ?? "");
  return content.map((c: any) => (typeof c?.text === "string" ? c.text : "")).join("\n");
}

function usage(ctx: any): number {
  try {
    const u = ctx?.getContextUsage?.();
    return u && u.contextWindow ? u.tokens / u.contextWindow : 0;
  } catch { return 0; }
}

function norm(cwd: string, p: string): string {
  return relative(cwd, resolve(cwd, p.replace(/#[0-9A-Fa-f]{4}$/, "")));
}
function readPath(input: any): string {
  return String(input?.path ?? "").replace(/:\d+(?:-\d+)?$/, "");
}
const TREE_RE = /(?:^|\/)((?:backend\/(?:app|tests)|frontend\/src)\/[^/]+)\/[^/]+/;
/** 파일이 속한 층 — `backend/app/<층>`·`backend/tests/<층>`·`frontend/src/<층>`. 층 아래가 아닌 파일은 null. */
export function treeOf(file: string): string | null {
  return TREE_RE.exec(file)?.[1] ?? null;
}
const INDEX_FILE = /(?:^|\/)(?:__init__\.py|index\.tsx?)$/;
const BARE_LINES = 10;
const SIBLING_CAP = 3;
/**
 * 붙잡을 때 이름 붙일 형제 — 확장자를 뗀 파일명의 앞머리나 뒷머리가 가장 길게 겹치는 것부터, 같으면 나중에 읽은 것부터.
 * `lost` 는 읽은 순서다. 측정(decks/harness-history): 앞머리만 볼 때는 `<도메인>_portal`·`<도메인>.service` 처럼 뒤가 같은
 * 형제가 붙잡기 60건 중 3건에서 셋 밖으로 밀렸다.
 */
export function lostSiblings(file: string, lost: string[]): string[] {
  const base = (p: string) => p.slice(p.lastIndexOf("/") + 1).replace(/\.[A-Za-z]+$/, "");
  const head = (a: string, b: string) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; };
  const tail = (a: string, b: string) => { let i = 0; while (i < a.length && i < b.length && a[a.length - 1 - i] === b[b.length - 1 - i]) i++; return i; };
  const shared = (a: string, b: string) => Math.max(head(a, b), tail(a, b));
  return lost.map((p, i) => ({ p, i, s: shared(base(p), base(file)) }))
    .sort((a, b) => b.s - a.s || b.i - a.i).slice(0, SIBLING_CAP).map((x) => x.p);
}
function keptReads(entries: any[], firstKeptId: string): string[] {
  const at = (entries ?? []).findIndex((e) => e?.id === firstKeptId);
  if (at < 0) return [];
  return entries.slice(at)
    .flatMap((e) => (e?.type === "message" && e.message?.role === "assistant" && Array.isArray(e.message.content) ? e.message.content : []))
    .filter((x: any) => x?.type === "toolCall" && x.name === "read").map((x: any) => readPath(x.arguments)).filter(Boolean);
}

/** 세션 첫 사용자 메시지 = 과제 원문. 압축 뒤에도 원문이 남아야 이어 갈 수 있다. */
function taskText(entries: any[]): string {
  return firstUserText(entries) || "(task text not found — re-read the briefing named in your todo list)";
}
function firstUserText(entries: any[]): string {
  for (const e of entries ?? []) {
    const m = e?.message;
    if (e?.type === "message" && m?.role === "user") {
      const c = m.content;
      const text = Array.isArray(c) ? c.map((x: any) => (typeof x?.text === "string" ? x.text : "")).join("\n") : String(c ?? "");
      if (text.trim()) return text.trim();
    }
  }
  return "";
}

function renderNote(n: Note): string {
  const list = (title: string, xs: string[]) => (xs.length ? `### ${title}\n${xs.map((x) => `- ${x}`).join("\n")}\n` : "");
  return [list("Done", n.done), list("Changed files", n.changed_files), list("Decisions", n.decisions),
    list("Contracts", n.contracts), list("Remaining", n.remaining), `### Next\n${n.next}\n`, list("Still red", n.red)]
    .filter(Boolean).join("\n");
}

/**
 * check-changed 출력에서 리셋 요약에 싣는 줄 — 판정 줄, 검사 FAIL 줄, 실패·수집 오류 테스트 노드, 커버리지 문턱 줄, 그리고 끝에 다시
 * 찍는 위치 줄(`app/x.py:211: <원문> — in fn()`, 커버리지 빠진 줄과 ruff 위치)과 한 모듈 반복 안내. 측정(decks/harness-history):
 * 커버리지 한 줄이 게이트 FAIL 원인이었던 세션에서 요약은 "Required test coverage … 99.99%" 만 싣고 그 줄의 위치를 뺐다 — 리셋 뒤
 * 모델은 빠진 줄을 다시 찾느라 남은 시간을 썼다.
 */
const GATE_LINE = /^FAIL\b|^FAILED\s|^ERROR\s+\S+\.py|^check-changed: (?:RED|\d+ FAIL)|Required test coverage of \d+% not reached|Coverage failure|^\S+\.py:\d+[: ]|^iterate on one module:/;
const GATE_LINES = 16;

/** 리셋 요약에 넣을 마지막 검증 상태 — 무엇을 돌렸고 무엇이 빨갰는지, 그 뒤 도구 호출이 몇 번 있었는지. */
export function verificationState(
  gate: { command: string; ok: boolean; lines: string[]; at: number } | null,
  unit: { command: string; ok: boolean; at: number; lines?: string[] } | null,
  now: number,
): string {
  const parts: string[] = [];
  if (gate) {
    parts.push(`- \`make check-changed\` ${gate.ok ? "was green" : "was RED"} (${now - gate.at} tool events ago)` +
      (gate.lines.length ? `:\n${gate.lines.map((l) => `    ${l}`).join("\n")}` : ""));
  } else parts.push("- `make check-changed` has not run yet this session.");
  if (unit) {
    parts.push(`- last unit verification \`${unit.command}\` ${unit.ok ? "passed" : "failed"} (${now - unit.at} tool events ago)` +
      (unit.lines?.length ? `:\n${unit.lines.map((l) => `    ${l}`).join("\n")}` : ""));
  }
  parts.push("Anything changed since then is unverified — rerun before relying on it.");
  return `## Last verification (tool log)\n${parts.join("\n")}`;
}

const DONE_CAP = 30;

/**
 * 목록 필드를 한 줄 한 항목으로 — 모델은 배열 대신 `- a\n- b` 꼴의 문자열 하나를 자주 넘긴다(실측: 메모 14개 전부).
 * 그러면 메모 하나가 항목 하나라 중복 제거·상한이 메모 단위로 돌아, 요약 Done 이 앞 메모 8개를 통째로 다시 실었다(150줄).
 * 글머리표·번호와 요약이 붙인 `(earlier note)` 표시도 뗀다 — 모델이 요약의 표시를 다음 메모에 그대로 베낀다.
 */
function lines(x: unknown): string[] {
  const items = Array.isArray(x) ? x : x === undefined || x === null ? [] : [x];
  const out = items.flatMap((v) => String(v).split("\n"))
    .map((v) => v.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").replace(/^\(earlier note\)\s*/, "").trim()).filter(Boolean);
  return [...new Set(out)];
}

/**
 * 과제 원문이 가리키는 요구 문서(`.md`) 원문 — 리셋을 넘어 남아야 하는 것은 과제 한 줄이 아니라 그것이 가리키는 문서다.
 * 실측(decks/harness-history, 세션 10개): 첫 리셋이 요구 문서를 읽은 직후에 오고, 그 뒤 쓴 층의 값(이름·상수·기본값·기대값)이
 * 문서 대신 열어 둔 형제 파일에서 왔다. "다시 읽어라" 끝줄로는 재독이 늘지 않았다(18회 중 2회). 한 세션은 문서의
 * "라우터·프런트엔드 없음" 줄이 사라진 뒤 92분을 금지된 산출물에 썼다. 그래서 문서를 그대로 싣는다. 프로젝트 규칙·스킬
 * (`.omp/`)은 절 단위로 다시 읽으면 되므로 싣지 않는다.
 *
 * 문서는 크기와 무관하게 전문을 읽는다 — 산출물 대조·이름 대조는 전문으로 하고, 상한(`DOC_CAP`)은 요약에 싣는
 * 원문 인용에만 건다. 측정(decks/harness-history): 상한을 "읽지 않음" 으로 걸어 두었을 때 상한을 조금 넘는 스펙 하나가 리셋마다
 * 원문·산출물 줄·이름 줄을 함께 잃었고, 그 판의 레퍼런스 결함은 전부 그 세 절이 잡을 종류였다.
 */
const DOC_CAP = 16_000;
export function requirementDocFiles(task: string, cwd: string): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const m of task.matchAll(/(?:^|[\s`'"(])((?:\/|\.{1,2}\/)?[\w./-]+\.md)\b/g)) {
    const path = resolve(cwd, m[1]);
    if (/\/\.omp\//.test(path) || out.some((o) => o.path === path)) continue;
    try {
      if (!existsSync(path)) continue;
      out.push({ path, text: readFileSync(path, "utf-8").trim() });
    } catch { /* 읽지 못한 문서는 원문 경로가 과제에 남아 있다 */ }
  }
  return out;
}
/** 요약에 싣는 원문 인용 — 상한 안이면 전문, 넘으면 상한 안의 마지막 줄바꿈까지. */
function quoteOf(text: string): string {
  if (text.length <= DOC_CAP) return text;
  const cut = text.lastIndexOf("\n", DOC_CAP);
  return text.slice(0, cut > 0 ? cut : DOC_CAP).trimEnd();
}
function renderDocs(docs: { path: string; text: string }[]): string {
  const quote = (d: { path: string; text: string }) => {
    const q = quoteOf(d.text);
    return q.length === d.text.length ? q
      : `${q}\n\n(truncated: the first ${q.length} of ${d.text.length} characters of this document — read the rest of ${d.path} by section)`;
  };
  return docs.length ? `## Requirement documents the task names (verbatim)\n${docs.map((d) => `### ${d.path}\n${quote(d)}`).join("\n\n")}` : "";
}
export function requirementDocs(task: string, cwd: string): string {
  return renderDocs(requirementDocFiles(task, cwd));
}

/** 머리글이 `heading` 에 맞는 절들의 본문 줄(하위 절 포함, 같은 깊이 이하의 다음 머리글에서 끝난다). */
function sectionLines(doc: string, heading: RegExp): string[] {
  const out: string[] = [];
  let level = 0;
  for (const line of doc.split("\n")) {
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      if (level && h[1].length <= level) level = 0;
      if (!level && heading.test(h[2].trim())) level = h[1].length;
      continue;
    }
    if (level) out.push(line);
  }
  return out;
}

/**
 * 요구 문서의 Deliverables(산출물) 절에서 표·목록 줄의 백틱 경로. `{a,b}` 는 펼치고 `<n>`·`*` 는 경로 조각 하나로 읽는다.
 * 파일 확장자가 없는 백틱(이름·상수)과 절 밖·산문 줄의 경로는 뺀다.
 */
const DELIVERABLE_EXT = /\.(?:py|tsx?|jsx?|json|http|md|svg|ya?ml|css|sql|html|toml)$/;
export function deliverablePatterns(doc: string): string[] {
  const out: string[] = [];
  for (const line of sectionLines(doc, /^(?:deliverables|산출물)(?![A-Za-z])/i)) {
    if (!/^\s*(?:\||[-*]\s)/.test(line)) continue;
    for (const m of line.matchAll(/`([^`\s]+)`/g)) {
      for (const p of expandBraces(m[1])) if (DELIVERABLE_EXT.test(p)) out.push(p.replace(/^\.\//, ""));
    }
  }
  return [...new Set(out)];
}

/**
 * 요구 문서가 글자로 고정한 함수·메서드·클래스 이름. 이름을 고정하는 절(머리글이 Names/이름/계약/Contract/Deliverables/산출물 로
 * 시작하거나 "fixed"/"고정" 을 단 절)의 백틱 안에서 호출 꼴 `name(`(점 경로는 마지막 조각, `def ` 접두는 벗긴다), `CamelCase`
 * 식별자, 밑줄이 든 홀 `snake_case`(메서드 목록·표·툴 이름 — 밑줄 없는 홀 소문자는 매개변수·낱말이라 뺀다)를 뽑는다. 상수(ALL_CAPS)·
 * 경로·점 경로의 모듈 이름·언어 내장 타입은 뺀다 — 정의·import·문자열로 대조할 수 있는 것만.
 */
const FIXED_HEADING = /^(?:names|이름|계약|contract|deliverables|산출물)(?![A-Za-z])|\bfixed\b|고정/i;
const CALL_RE = /^(?:async\s+def\s+|def\s+)?([A-Za-z_][\w.]*)\s*\(/;
const CAMEL_RE = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/;
const SNAKE_RE = /^[a-z_][a-z0-9_]*$/;
const BUILTIN_NAME = /^(?:None|True|False|Any|Optional|Literal|Annotated|Sequence|Mapped|Integer|String|DateTime|Boolean|Text|Date|Decimal|Record|Promise|Array)$/;
export function fixedNames(doc: string): string[] {
  const out: string[] = [];
  for (const line of sectionLines(doc, FIXED_HEADING)) {
    for (const m of line.matchAll(/`([^`]+)`/g)) {
      const span = m[1].trim();
      const call = CALL_RE.exec(span);
      const ident = call ? call[1] : /^[A-Za-z_][\w.]*$/.test(span) ? span : "";
      if (!ident) continue;
      const name = ident.split(".").pop() as string;
      if (BUILTIN_NAME.test(name) || name.startsWith("_")) continue;
      const snake = SNAKE_RE.test(name) && (call !== null || (!ident.includes(".") && name.includes("_")));
      if (CAMEL_RE.test(name) || snake) out.push(name);
    }
  }
  return [...new Set(out)];
}
function fixedNamesOf(docs: { text: string }[]): string[] {
  return [...new Set(docs.flatMap((d) => fixedNames(d.text)))];
}
/**
 * 트리가 정의하거나 들여오거나 문자열로 쓰는 이름 — 파이썬 `def`/`class`/할당·import, 타입스크립트 선언·import, 따옴표 안의 식별자
 * (표·툴·엔티티 이름은 `__tablename__`·`name=` 의 문자열로만 존재한다). 바뀌지 않은 파일의 정의는 과제 전부터 있던 이름이고, 어디선가
 * import 하는 이름은 라이브러리의 것이다(문서가 "이 타입으로 바꾸지 말라" 고 든 외부 타입이 "정의 없음" 으로 실리면 거꾸로 읽힌다).
 * 파일 512개 ~4MB 를 읽는 데 수십 ms — 리셋마다 한 번이다.
 */
const DEF_DIRS = ["backend/app", "backend/tests", "frontend/src"];
const DEF_PY = /^\s*(?:async\s+def|def|class)\s+([A-Za-z_]\w*)|^\s*([A-Za-z_]\w*)\s*(?::[^=\n]*)?=(?!=)/gm;
const DEF_TS = /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:class|interface|type|function|const|let|enum)\s+([A-Za-z_]\w*)/gm;
const IMPORT_RE = /^\s*(?:from\s+\S+\s+)?import\s+(?:type\s+)?(\([^)]*\)|\{[^}]*\}|[^\n;]*)/gm;
const STRING_NAME_RE = /["']([A-Za-z_]\w*)["']/g;
export function definedNames(cwd: string): Set<string> {
  const out = new Set<string>();
  for (const dir of DEF_DIRS) {
    const base = resolve(cwd, dir);
    if (!existsSync(base)) continue;
    for (const rel of readdirSync(base, { recursive: true }) as string[]) {
      if (!/\.(?:py|tsx?)$/.test(rel) || /(^|\/)node_modules\//.test(rel)) continue;
      let src = "";
      try { src = readFileSync(resolve(base, rel), "utf-8"); } catch { continue; }
      for (const m of src.matchAll(rel.endsWith(".py") ? DEF_PY : DEF_TS)) out.add(m[1] ?? m[2]);
      for (const m of src.matchAll(IMPORT_RE)) for (const w of m[1].matchAll(/[A-Za-z_]\w*/g)) out.add(w[0]);
      for (const m of src.matchAll(STRING_NAME_RE)) out.add(m[1]);
    }
  }
  return out;
}
const NAMES_CAP = 15;
/** 리셋 요약의 이름 대조 한 줄 — 문서가 고정했는데 트리 어디에도 정의·import·문자열이 없는 이름만. 전부 있으면 빈 문자열. */
export function namesState(names: string[], known: Set<string>): string {
  const missing = names.filter((n) => !known.has(n));
  if (!missing.length) return "";
  const shown = missing.slice(0, NAMES_CAP).map((n) => `\`${n}\``).join(", ") + (missing.length > NAMES_CAP ? ` (+${missing.length - NAMES_CAP} more)` : "");
  return "## Names vs. definitions (requirement document, working tree)\n" +
    `- Names the requirement fixes that nothing in the tree defines yet: ${shown} — define them under exactly these names and signatures; ` +
    "a sibling's shape, your own test, or a check's rename/delete prescription does not override them.";
}
function deliverablesOf(docs: { text: string }[]): string[] {
  return [...new Set(docs.flatMap((d) => deliverablePatterns(d.text)))];
}
function expandBraces(p: string): string[] {
  const m = /\{([^{}]*)\}/.exec(p);
  if (!m) return [p];
  return m[1].split(",").flatMap((alt) => expandBraces(p.slice(0, m.index) + alt + p.slice(m.index + m[0].length)));
}
/** 바뀐 파일이 산출물 패턴 하나와 맞는가 — 패턴은 경로 꼬리로 맞춘다(`models/x.py` 는 `backend/app/models/x.py`). */
export function matchesDeliverable(file: string, patterns: string[]): boolean {
  return patterns.some((p) => patternRe(p).test(file));
}
// 리비전 파일은 번호만 맞춘다 — 슬러그는 `make migrate-gen` 이 메시지에서 짓고 손으로 쓴 파일은 가드가 거절하므로, 문서가 적은
// 파일명과 실제 이름은 늘 다르다. 채점도 번호로 맞춘다.
const REVISION_RE = /^(.*alembic\/versions\/(?:\d+|<[^>]*>))_[^/]*\.py$/;
function patternRe(p: string): RegExp {
  const body = p.replace(REVISION_RE, "$1_*.py").split(/(<[^>]*>|\*\*|\*)/).map((t) =>
    t === "**" ? ".*" : t === "*" || /^<[^>]*>$/.test(t) ? "[^/]+" : t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("");
  return new RegExp(`(?:^|/)${body}$`);
}
/**
 * 과제 문구가 이름 붙인 요구서의 산출물 중 작업 트리에서 아직 바뀌지 않은 것 — 마감 게이트가 한 번 짚는다. git 이 없으면 판정하지 않는다.
 */
export function untouchedDeliverables(task: string, cwd: string): string[] {
  const changed = changedFiles(cwd);
  if (!changed) return [];
  return deliverablesOf(requirementDocFiles(task, cwd)).filter((p) => !changed.some((f) => patternRe(p).test(f)));
}
// 요청이 이름 붙이지 않은 기존 코드 — 과제 문구에도 요구서에도 없는 기존 `app/` 파일의 줄을 고쳐 쓰면, 다른 호출자와 기존 테스트가
// 고정한 동작이 바뀐다. 측정(decks/harness-history): 그런 세션 5개가 전부 오답이었고 정답 세션 73개과 레퍼런스 7개에는 없었다 — 공용 원장의
// `floor` 의미, 감사 믹스인의 열, 연동 클라이언트의 수 읽기, 에이전트 읽기 실행기의 답 모양을 자기 테스트에 맞춰 바꾼 것들이다.
// 경로로 꼽던 판(`app/core/*`·`models/base.py`)은 에이전트 실행기를 못 봤다. 배선 파일(main·dependencies·레지스트리)은 줄을
// 더할 뿐 고쳐 쓰지 않으므로 걸리지 않는다.
const EXISTING_APP_RE = /(?:^|\/)app\/.+\.py$/;
/**
 * 과제 문구·요구서가 이름 붙이지 않았는데 기존 줄이 고쳐 쓰인 `app/` 파일(이미 있던 파일만) — 마감 게이트가 산출물 확인과 함께 한 번 짚는다.
 */
export function sharedBaseEdits(task: string, cwd: string): string[] {
  const r = spawnSync("git", ["diff", "--name-only", "--diff-filter=M", "--relative", "HEAD"], { cwd, encoding: "utf-8" });
  if (r.status !== 0) return [];
  const docs = requirementDocFiles(task, cwd);
  const patterns = deliverablesOf(docs);
  const said = [task, ...docs.map((d) => d.text)].join("\n");
  return String(r.stdout).split("\n").filter((f) =>
    EXISTING_APP_RE.test(f) && !patterns.some((p) => patternRe(p).test(f)) && !namedIn(said, f) && rewritesExisting(f, cwd));
}
/** 글이 그 파일을 이름으로 부르는가 — 전체 경로, `app/` 부터, 또는 `app/` 아래 경로 어느 것으로든. */
function namedIn(said: string, file: string): boolean {
  const under = file.split(/(?:^|\/)app\//)[1] ?? file;
  return said.includes(file) || said.includes(`app/${under}`) || said.includes(under);
}
/** 있던 코드 줄이 사라졌는가 — import·주석·독스트링 줄, 더한 줄에 그대로 다시 나오는 줄(옮김·줄바꿈), 목록의 낱 항목은 세지 않는다. */
function rewritesExisting(file: string, cwd: string): boolean {
  const r = spawnSync("git", ["diff", "-U0", "--relative", "HEAD", "--", file], { cwd, encoding: "utf-8" });
  if (r.status !== 0) return false;
  const body = String(r.stdout).split("\n").filter((l) => !/^(?:---|\+\+\+) /.test(l));
  const bare = (l: string) => l.slice(1).trim().replace(/,$/, "");
  const added = new Set(body.filter((l) => l.startsWith("+")).map(bare));
  return body.some((l) => l.startsWith("-") && bare(l) !== "" && !/^(?:#|import |from |"""|''')/.test(bare(l)) &&
    !/^[\w."']+$/.test(bare(l)) && !added.has(bare(l)));
}
/** 리셋 요약의 산출물 대조 두 줄 — `changed` 는 리셋 시점의 작업 트리 변경. 산출물이 없으면 빈 문자열. */
export function deliverableState(patterns: string[], changed: string[]): string {
  if (!patterns.length) return "";
  const cap = (xs: string[]) => (xs.length ? xs.slice(0, 20).join(", ") + (xs.length > 20 ? ` (+${xs.length - 20} more)` : "") : "(none)");
  const untouched = patterns.filter((p) => !changed.some((f) => patternRe(p).test(f)));
  const outside = changed.filter((f) => /(^|\/)(?:app|src)\//.test(f) && !matchesDeliverable(f, patterns));
  return "## Deliverables vs. changes (requirement document, working tree)\n" +
    `- Deliverables not changed yet: ${cap(untouched)}\n` +
    `- Changed app/ or src/ files outside the deliverables: ${cap(outside)}`;
}

function renderSummary(task: string, notes: Note[], written: string[], since: string[], verification = "", docs = "", deliverables = "", names = ""): string {
  // 메모가 한 장도 없으면(메모 없는 방식에서 모델이 스스로 쓰지 않았을 때) 메모 절과 그 절을 가리키는 문구를 뺀다.
  const last: Note | undefined = notes[notes.length - 1];
  // done 은 모든 메모의 항목을 줄 단위로 합쳐(lines() 가 중복을 지운다) 최근 DONE_CAP 개만 싣는다. 모델이 메모마다 지금까지의
  // 전부를 다시 적어 요약이 리셋마다 불었다(실측: 마지막 요약 done 147~177항목) — 메모에는 지난 메모 이후 것만 적게 하고,
  // 앞의 것은 여기서 잇는다. 바뀐 파일은 아래 도구 기록 절이 이미 다 보인다.
  const all = lines(notes.flatMap((n) => n.done));
  const done = all.slice(-DONE_CAP);
  const dropped = all.length - done.length;
  return [
    last ? "The context was reset at a checkpoint you wrote. What follows is everything that survived."
      : "The context was reset. What follows is everything that survived — the task, its requirement documents and what the tool log knows.",
    `## Task (verbatim)\n${task}`,
    docs,
    last ? `## Your checkpoint\n${renderNote({ ...last, done, changed_files: last.changed_files.filter((f) => !written.includes(f)) })}` +
      (dropped > 0 ? `\n(${dropped} older done items omitted)` : "") : "",
    `## Files changed this session (tool log)\n${written.map((f) => `- ${f}`).join("\n") || "- (none)"}`,
    last && since.length ? `## Changed after the checkpoint was written\n${since.map((f) => `- ${f}`).join("\n")}` : "",
    verification,
    deliverables,
    names,
    // 되돌림: 요구 문서를 다시 읽으라던 끝줄은 리셋 직후 재독을 늘리지 못했고(18회 중 2회), 한 세션은
    // 읽기 단계를 통째로 되풀이해 리셋이 한 번 더 왔다. 앞 메모 remaining 잇기도 문구가 조금만 달라도 끝난 항목을 되살려
    // 유령 항목이 22개까지 쌓였고 살린 산출물은 0이었다 — 둘 다 걷어낸다.
    // 문서와 자기 메모가 어긋나면 문서가 이긴다 — 리셋 직후 모델은 원문 아래 실린 자기 Decisions·Done(틀린 가설 포함)을 따랐다.
    "Earlier reads are gone. Names, constants, defaults, scope and expected values come from the requirement documents " +
      `above, not from a sibling file${last ? " — where your checkpoint's decisions disagree with them, the documents win" : ""}. ` +
      "Re-read other files only by the range you need; a rulebook only by section.",
  ].filter(Boolean).join("\n\n");
}

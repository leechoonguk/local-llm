/**
 * sandbox 하네스 점검 규칙의 경계 검사 — `make check-sandbox-harness-review`.
 *
 * 지키는 것 하나: **피험자 트리의 규칙은 자기 밖을 가리키지 않는다.** `sandbox/.omp/rules/*.md`·`sandbox/.omp/maintainer/*.md` 가
 * `bench/`·`.claude/` 경로나 벤치 어휘(셀·캠페인·세션 코퍼스)를 쓰면, 그 프로젝트의 표준 문서가
 * 바깥 실험을 알아야 하는 문서가 된다. 측정과 판정은 이 워크스페이스에 남는다.
 *
 * 다른 검사와 같은 `Check` 모듈 계약(`export const check`)을 따른다 — 예전엔 톱레벨 스크립트라
 * `post-edit` 훅이 `mod.check.run` 을 못 찾아 편집마다 "검사 자체가 실패" 오탐을 냈다(2026-09-06).
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { type Check, type Issue, isMain, runCli } from "./lib/harness.ts";
import { sandboxPath, sandboxRel } from "./lib/sandbox.ts";

// 경로뿐 아니라 **실험 어휘**도 막는다 — 첫 판은 경로만 보다가 RULES.md 의 "풀링 n=11", "역대 최속 셀"
// 같은 문장을 통과시켰다. 프로젝트 표준 문서는 자기 규칙을 말하지, 우리 실험을 인용하지 않는다.
const OUTWARD = /\.claude\/|(^|\s)bench\/|llm-bench|세션 코퍼스|캠페인|벤치|역대 최속|풀링 n=|측정 n=|셀에서 실측/;

// 영어 벤치 어휘와 "셀"·"피험자" — 첫 어휘 목록은 한국어뿐이라 규칙 문서의 "a bench subject", "benchmark cell" 과
// 훅 주석의 "셀"·r번호가 그대로 통과했다(2026-12-03 일반화 감사: 규칙 4곳, 훅·익스텐션 주석 90여 줄).
// `BENCH_…` 는 세션을 띄우는 쪽과의 환경 변수 계약이라 식별자로 둔다.
const BENCH_WORDS = /(?<![A-Z_])bench(?:mark(?:ed|s)?)?(?![A-Z_])|\bcampaigns?\b|피험자|(?<![가-힣])셀(?![프렉러])/i;
// 실행 번호(r7, r133)는 코드 파일에서만 본다 — 규칙 문서의 `r1`·`r3` 은 에이전트 결과 참조라는 제 도메인 낱말이다.
const RUN_NUMBER = /(?<![\w`"'])r\d{1,3}(?![\w`"'])/;
// 과제의 정답 이름(sandbox/SANDBOX.md "벤치 예약 이름"과 과제 스펙의 식별자) — 판정 로직은 물론 주석·예시에도 두지 않는다.
// 하네스가 과제의 답을 이름으로 알면 그 검사는 프로젝트 표준이 아니라 과제 맞춤이다. 예약 이름을 더하면 여기도 더한다.
const TASK_NAMES =
  /vehicle|grounded|syncboard|parking|pklt|fleet|shortage|library_get_title|LibraryAvailability|TitleAvailability|summarizer|city-mobility|purge_stale_users|purge_old_integration_calls/i;

const TEXT = /\.(?:md|ts|mjs|js|ya?ml|json|py)$/;

function walk(dir: string, into: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "state" || entry.name === "node_modules") continue;
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) walk(abs, into);
    else if (TEXT.test(entry.name)) into.push(abs);
  }
}

export function run(root: string): Issue[] {
  const issues: Issue[] = [];
  const omp = sandboxPath(root, ".omp");
  if (!existsSync(omp)) return issues;
  // 문서가 사는 디렉터리는 둘이다 — 모델에게 목록으로 실리는 rules/ 와, 하네스 자체를 다루는 maintainer/(2026-12-05 분리).
  const docDirs = [join(omp, "rules"), join(omp, "maintainer")];

  // 규칙 디렉터리뿐 아니라 sticky 문서(RULES.md·AGENTS.md)도 본다 — 첫 판에서 그 둘을 빼놓았고,
  // 실제로 벤치 어휘가 RULES.md 로 새어 들어가 있었다.
  const documents = new Set<string>();
  for (const extra of ["RULES.md", "AGENTS.md"]) {
    const abs = join(omp, extra);
    if (existsSync(abs)) documents.add(abs);
  }
  for (const dir of docDirs) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".md"))) documents.add(join(dir, f));
  }
  // 하네스 전체(훅·익스텐션·AST 규칙·스킬·설정)도 본다 — 모델은 훅 소스와 주석도 읽는다.
  const all: string[] = [];
  walk(omp, all);
  for (const abs of all) {
    const f = abs.replace(`${omp}/`, "");
    const where = (i: number) => `${sandboxRel(".omp")}/${f}:${i + 1}`;
    const code = /\.(?:ts|mjs|js|ya?ml)$/.test(abs);
    readFileSync(abs, "utf-8").split("\n").forEach((line, i) => {
      if (documents.has(abs) && OUTWARD.test(line)) {
        issues.push(`${where(i)}: 피험자 트리의 규칙이 바깥 워크스페이스를 가리킨다 — 측정·판정은 bench/ 와 .claude/rules/sandbox-harness-review.md 에 둔다`);
      } else if (BENCH_WORDS.test(line) || (code && RUN_NUMBER.test(line))) {
        issues.push(`${where(i)}: 하네스에 벤치 어휘(bench·셀·피험자·캠페인·실행 번호)가 있다 — 그 프로젝트의 말("세션")로 쓰고, 실험 서술은 decks/harness-history 에 둔다`);
      }
      const name = TASK_NAMES.exec(line);
      if (name) {
        issues.push(`${where(i)}: 하네스에 과제의 정답 이름 \`${name[0]}\` 이 있다 — 검사·규칙·주석은 기준선에 있는 이름이나 중립 예로 쓴다(sandbox/SANDBOX.md 예약 이름)`);
      }
    });
  }
  return issues;
}

export const check: Check = { name: "check-sandbox-harness-review", run };
if (isMain(import.meta.url)) runCli(check);

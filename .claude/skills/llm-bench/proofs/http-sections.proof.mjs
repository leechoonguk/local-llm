// .http 절 중복 판정 프루프(2026-10-31, 하네스 루프). 근거: agent-tool 4세션(r4·r8·r9·r10)이 새 절을 파일 중간에 넣어 번호만
// 겹쳤는데, 검사는 "중복 블록이니 지우고 번호는 고치지 마라"고 처방했다 — 따르면 정당한 블록이 지워진다.
// 계약: 같은 제목이 두 번이면 중복 블록, 번호만 겹치면 순서 어긋남(다시 매기라)으로 말한다.
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const { parseRequests, parseSections, checkStructure } = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/backend-api-http.ts`).href);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };
const issues = (titles) => {
  const http = titles.map(([n, t]) => `### ${n}. ${t}\nGET {{baseUrl}}/x\n`).join("\n");
  return checkStructure("x", http, parseRequests(http), parseSections(http));
};

const renum = issues([[1, "목록 — 200"], [2, "상세 — 200"], [2, "새 상세 — 200"], [3, "삭제 — 204"]]);
check("H1: a reused number under a new title is not called a duplicate block", !renum.some((l) => /duplicated section/.test(l)));
check("H2: it is reported as out of sequence instead", renum.some((l) => /out of sequence/.test(l)));
const dup = issues([[1, "목록 — 200"], [2, "상세 — 200"], [3, "상세 — 200"]]);
check("H3: the same title twice is a duplicated block to delete", dup.some((l) => /duplicated section block\(s\): "3\. 상세 — 200".*Delete the duplicate/.test(l)));

{
  // 여러 줄 라우트 데코레이터(decks/harness-history, r134 vehicle): `responses=` 를 단 데코레이터 넷이 줄을 넘자 판독기 아홉 곳이
  // 라우트를 못 봤다 — 핸들러는 "아무도 참조하지 않는 함수", 프런트 호출은 "어느 라우터도 서빙하지 않음"으로 보고됐다.
  // 계약: 라우트는 괄호 짝으로 한 곳(routeHeads)에서 읽는다 — 한 줄 꼴과 여러 줄 꼴이 같은 경로·핸들러·반환형을 낸다.
  const { routeHeads } = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/backend-layout.ts`).href);
  const oneLine = `@router.get("/{x_id}")\nasync def get_x(\n    x_id: UUID,\n    current_user: CurrentUserDep,\n) -> XReadResponse:\n    return 1\n`;
  const broken = `@router.get(\n    "/{x_id}",\n    responses={status.HTTP_404_NOT_FOUND: {"description": "Not found (gone)"}},\n    dependencies=[Depends(limit)],\n)\nasync def get_x(\n    x_id: UUID,\n    current_user: CurrentUserDep,\n) -> XReadResponse:\n    return 1\n`;
  const pick = (src) => routeHeads(src).map((h) => [h.verb, h.path, h.name, h.returns, /x_id: UUID/.test(h.params)].join("|"));
  check("H4: a one-line route decorator is read with its handler and return type", pick(oneLine).join() === "get|/{x_id}|get_x|XReadResponse|true");
  check("H5: the same route broken over lines reads the same", pick(broken).join() === pick(oneLine).join());
  check("H6: two routes in one module are two heads, each with its own handler", routeHeads(`${broken}\n\n@router.delete("/{x_id}")\nasync def delete_x(x_id: UUID) -> OkResponse:\n    return 1\n`).map((h) => h.name).join() === "get_x,delete_x");
}

{
  // 시드 행 튜플(decks/harness-history, r135 ledger): 시드가 `("PKLT_CD", "/PKLT_CD", …)` — 큰따옴표에 대문자 키 — 였고
  // 작은따옴표·소문자 키만 읽던 리더 넷이 행을 못 봤다. "seeds no paging keys"·"answers no RESPONSE rows" 가 났고(둘 다 있었다),
  // 세션은 키를 소문자로만 바꿔 맞게 써 둔 열 이름을 와이어 약어로 돌렸다(81.6분, 9/14).
  // 계약: 행은 한 곳(seedTuples)에서 따옴표·대소문자와 무관하게 읽고, 와이어 이름인 키는 읽은 그대로 짚는다.
  const { seedTuples, wireNamedKeys } = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/backend-migration-policy.ts`).href);
  const single = `REQUEST_ROWS = [\n    ('page_no', 'page_no', 'PATH', 'CALLER', None, 'INTEGER', True,\n     '페이지 번호', 3),\n]\nRESPONSE_ROWS = [\n    ('parking_lot_code', '/PKLT_CD', 'STRING', '주차장코드 — 자연키 (String(14), 4,820 고유값)', True, 0),\n]\n`;
  const double = single.replaceAll("'", '"');
  const lead = (src) => seedTuples(src).map((row) => row.slice(0, 4).join("|")).join(" ; ");
  check("H7: a single-quoted seed row reads as its leading strings, up to the first non-string", lead(single) === "page_no|page_no|PATH|CALLER ; parking_lot_code|/PKLT_CD|STRING|주차장코드 — 자연키 (String(14), 4,820 고유값)");
  check("H8: the same rows in double quotes read the same", lead(double) === lead(single));
  check("H9: an upper-case key is read as written, not dropped", seedTuples(`ROWS = [\n    ("PKLT_CD", "/PKLT_CD", "STRING", "주차장코드", True, 0),\n]\n`)[0][0] === "PKLT_CD");
  check("H10: a bracket inside a comment, a docstring or a description opens no row", seedTuples(`"""Seed ("a", "b") rows."""\n# old: ('x', 'y')\nROWS = [\n    ('k', '/W', 'STRING', "see ('p', 'q')", True),\n]\n`).map((row) => row[0]).join() === "k");
  const named = (rows) => wireNamedKeys(`REQUEST_ROWS = [\n${rows.request ?? ""}]\nRESPONSE_ROWS = [\n${rows.response ?? ""}]\n`).join("; ");
  check("H11: a response key that is the wire abbreviation is named, lower-cased or as written", named({ response: `    ('pklt_cd', '/PKLT_CD', 'STRING', 'x', True, 0),\n    ("TOT_PKLT_CNT", "/TOT_PKLT_CNT", "STRING", "x", False, 1),\n` }) === "pklt_cd (wire /PKLT_CD); TOT_PKLT_CNT (wire /TOT_PKLT_CNT)");
  check("H12: a key taken from the description is not, nor a single word the description itself uses", named({ response: `    ('parking_lot_code', '/PKLT_CD', 'STRING', 'x', True, 0),\n    ('isbn', '/ISBN', 'STRING', 'x', True, 1),\n` }) === "");
  check("H13: a caller input keyed by its wire name is named in either case and at any location; a path parameter is not", named({ request: `    ("PKLT_KND", "PKLT_KND", "PATH_QUERY", "CALLER", None, "STRING", False, "x", 5),\n    ('oper_instt_nm', 'OPER_INSTT_NM', 'QUERY', 'CALLER', None, 'STRING', False, 'x', 6),\n    ('LOT_TY', 'LOT_TY', 'PATH', 'CALLER', None, 'STRING', False, 'x', 8),\n    ('parking_kind', 'PKLT_KND', 'QUERY', 'CALLER', None, 'STRING', False, 'x', 7),\n    ('page_no', 'page_no', 'PATH', 'CALLER', None, 'INTEGER', True, 'x', 3),\n` }) === "PKLT_KND (wire PKLT_KND); oper_instt_nm (wire OPER_INSTT_NM); LOT_TY (wire LOT_TY)");
}

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);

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

{
  // 증명되지 않은 CALLER 입력의 문구(decks/harness-history, r146 ledger): 요청 파일이 입력을 와이어 이름으로 보냈는데 검사는
  // 소문자 키만 읽어 "빠졌다"고만 했다. r133~r146 ledger 34셀 중 12셀이 같은 FAIL 을 두 번 이상 받았고(첫~마지막 FAIL 평균 18분,
  // 나머지 22셀 2분), r146 한 셀은 이 검사를 고쳐 무효가 됐다.
  // 계약: 키는 대소문자와 무관하게 읽고, 빠진 입력마다 파일이 실제로 보낸 것을 말한다. 판정(200 블록에 단독 필터)은 그대로다.
  const { unprovenCallerInputs } = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/backend-api-http.ts`).href);
  const file = (blocks) => blocks.map(([n, title, inputs]) => `### ${n}. ${title}\nPOST {{baseUrl}}/providers/p/operations/find-x/execute\nContent-Type: application/json\n\n{\n  "inputs": ${JSON.stringify(inputs)}\n}\n`).join("\n");
  const run = (blocks, callers, wires = []) => {
    const http = file(blocks);
    return unprovenCallerInputs("f.http", "find-x", http, parseRequests(http), parseSections(http), callers, new Map(wires)).join("\n");
  };
  const paging = { page_no: 1, num_of_rows: 3 };
  const callers = ["page_no", "num_of_rows", "x_kind", "owner_name"];
  const wires = [["X_KND", "x_kind"], ["OWNR_NM", "owner_name"]];
  check("H14: every input alone in its own 200 block is proven", run([[1, "창 — 200", paging], [2, "종류 — 200", { ...paging, x_kind: "a" }], [3, "소유 — 200", { ...paging, owner_name: "b" }]], callers, wires) === "");
  const wired = run([[1, "창 — 200", paging], [2, "종류 — 200", { ...paging, X_KND: "a" }], [3, "소유 — 200", { ...paging, owner_name: "b" }]], callers, wires);
  check("H15: an input sent under its wire name is still unproven, and the message says what was sent and what key inputs takes", /no success-path block: x_kind —/.test(wired) && /x_kind — sent in block 2 as "X_KND", its wire name: `inputs` is keyed by the seed row's key \("x_kind"\)/.test(wired));
  check("H16: a wire name that maps to a seeded key is not also listed as an undeclared key", !/no seeded CALLER row declares/.test(wired));
  check("H17: the wire name is matched whatever its case", /x_kind — sent in block 2 as "x_knd", its wire name/.test(run([[1, "창 — 200", paging], [2, "종류 — 200", { ...paging, x_knd: "a" }]], ["page_no", "num_of_rows", "x_kind"], wires)));
  const crowded = run([[1, "둘 다 — 200", { ...paging, x_kind: "a", owner_name: "b" }]], callers, wires);
  check("H18: two filters in one block prove neither, and each is told which filter stood beside it", /x_kind — sent in block 1 beside other filter\(s\) \(owner_name\)/.test(crowded) && /owner_name — sent in block 1 beside other filter\(s\) \(x_kind\)/.test(crowded));
  const refused = run([[1, "창 — 200", paging], [2, "종류 — 422", { ...paging, X_KND: "a" }]], ["page_no", "num_of_rows", "x_kind"], wires);
  check("H19: an input sent only in a non-200 block is told the block's declared status", /x_kind — sent in block 2 as "X_KND", its wire name.*; which declares 422, not 200/.test(refused));
  const absent = run([[1, "창 — 200", paging], [2, "모름 — 200", { ...paging, colour: "a" }]], ["page_no", "num_of_rows", "x_kind"], wires);
  check("H20: an input nothing sends is told so, and a key no seeded row declares is named", /x_kind — in no block/.test(absent) && /no seeded CALLER row declares, so they prove nothing: colour/.test(absent));
  check("H21: a seeded key written in upper case is proven by the block that sends it as written", run([[1, "창 — 200", paging], [2, "종류 — 200", { ...paging, X_KND: "a" }]], ["page_no", "num_of_rows", "X_KND"]) === "");
  check("H22: the paging keys need no block of their own filter", run([[1, "창 — 200", paging]], ["page_no", "num_of_rows"]) === "");
  // 독립 검토가 짚은 경계: 판정을 바꾸지 않아야 하는 것들.
  const { inputKeys } = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/backend-api-http.ts`).href);
  check("H23: only the keys of the inputs object itself are read — not a nested value's, a handler's, or the next block's comment", inputKeys(`POST /x\n\n{\n  "inputs": {"page_no": 1, "x_kind" : {"Code": "a"}, "tags": [{"Id": 1}]}\n}\n\n> {% client.global.set("k", JSON.stringify({"Seen": 1})) %}\n\n# 와이어 "OWNR_NM": 가 아니다\n`).join() === "page_no,x_kind,tags");
  check("H24: a key sent twice is one filter, and a body with no inputs object gives its own keys", inputKeys(`{"inputs": {"x_kind": "a", "x_kind": "b"}}`).join() === "x_kind" && inputKeys(`{"x_kind": "a"}`).join() === "x_kind");
  check("H25: a nested value does not unprove the one filter beside the paging keys", run([[1, "종류 — 200", { ...paging, x_kind: { Code: "a" } }]], ["page_no", "num_of_rows", "x_kind"], wires) === "");
  check("H26: paging sent under its wire name is no second filter", !/x_kind/.test(run([[1, "종류 — 200", { pageNo: 1, numOfRows: 3, x_kind: "a" }]], ["page_no", "num_of_rows", "x_kind"], [["pageNo", "page_no"], ["numOfRows", "num_of_rows"]])));
  check("H27: a name that is itself a seeded key is never read as another key's wire name", !/kind — sent/.test(run([[1, "창 — 200", paging], [2, "유형 — 200", { ...paging, type: "a" }]], ["page_no", "num_of_rows", "kind", "type"], [["type", "kind"]])) && /kind — in no block/.test(run([[1, "창 — 200", paging], [2, "유형 — 200", { ...paging, type: "a" }]], ["page_no", "num_of_rows", "kind", "type"], [["type", "kind"]])));
}

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);

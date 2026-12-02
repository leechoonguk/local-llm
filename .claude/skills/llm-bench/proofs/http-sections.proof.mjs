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

{
  // 경로 자리·PATH 행 판독(decks/harness-history): "no PATH field fills" 로 보고된 자리 넷 중 셋 넘게는 행이 있었다 — 자리 이름을 키로 쓰고
  // 와이어는 달랐거나, 와이어에 중괄호를 붙였거나, 위치가 PATH 가 아니었다. 계약: 판정은 그대로이고, 이름마다 시드가 가진 것을 말한다.
  const { pathPlacementIssues } = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/backend-api-http.ts`).href);
  const { requestRowsOf } = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/backend-migration-policy.ts`).href);
  const seed = (lines) => `REQUEST_ROWS = [\n${lines.map((l) => `    (${l}),`).join("\n")}\n]\n`;
  const run = (template, lines) => {
    const rows = requestRowsOf(seed(lines));
    const declared = rows.filter((r) => r.location === "PATH" && r.wire !== "").map((r) => r.wire);
    return pathPlacementIssues("f.http", "find-x", template, declared, rows).join("\n");
  };
  check("H28: every placeholder filled by a PATH row of that wire name, and every PATH row placed, is silent", run("/{access_key}/{kind}/x", [`'access_key', 'access_key', 'PATH', 'SECRET', None, 'STRING'`, `"kind", "kind",\n     "PATH", "LITERAL", "json", "STRING"`]) === "");
  const keyed = run("/{access_key}/x", [`'access_key', 'apiKey', 'PATH', 'SECRET', None, 'STRING'`]);
  check("H29: a placeholder that is a row's key under another wire name is told which row and that the wire name is what is matched", /access_key — the row keyed "access_key" has wire_path "apiKey": a placeholder is replaced by the row whose wire_path is its name/.test(keyed));
  check("H30: the same row, read from the other side, is told its key is the template's placeholder", /seeds PATH field\(s\) apiKey with no placeholder.*apiKey — its row is keyed "access_key" and the template has \{access_key\}/.test(keyed));
  const braced = run("/{access_key}/x", [`'access_key', '{access_key}', 'PATH', 'SECRET', None, 'STRING'`]);
  check("H31: a wire name written with the template's braces is told so on both sides", /access_key — the row keyed "access_key" writes wire_path "\{access_key\}" with the braces/.test(braced) && /\{access_key\} — written with the braces: wire_path is the bare name/.test(braced));
  check("H32: a row of that wire name under another location is told the location", /page_no — the row with wire_path "page_no" \(key "page_no"\) has location QUERY, not PATH/.test(run("/x/{page_no}", [`'page_no', 'page_no', 'QUERY', 'CALLER', None, 'INTEGER'`])));
  check("H33: a row keyed by the placeholder under another wire and another location names both", /page_no — the row keyed "page_no" has wire_path "pageNo" and location QUERY/.test(run("/x/{page_no}", [`'page_no', 'pageNo', 'QUERY', 'CALLER', None, 'INTEGER'`])));
  check("H34: a placeholder no row names is told no row was read under it — also when its row has no location column the reader takes", /What the seed has: kind — no REQUEST row read with this name as its key or its wire_path$/.test(run("/x/{kind}", [`'page_no', 'pageNo', 'QUERY', 'CALLER', None, 'INTEGER'`, `'kind', 'kind', 'LITERAL', 'json'`])));
  const literal = run("/{kind}/x", [`'kind', 'json', 'PATH', 'LITERAL', 'json', 'STRING'`]);
  check("H35: a LITERAL row whose wire name is its own value is told the wire names the placeholder", /seeds PATH field\(s\) json .*json — its row is keyed "kind" and the template has \{kind\}/.test(literal) && /json — this is the row's value: wire_path names the placeholder the value replaces/.test(run("/x", [`'fmt', 'json', 'PATH', 'LITERAL', 'json', 'STRING'`])));
  const plain = run("/x", [`'x_kind', 'x_kind', 'PATH', 'CALLER', None, 'STRING'`]);
  check("H36: a PATH row the template simply does not place gets the standing advice and no note", /seeds PATH field\(s\) x_kind with no placeholder/.test(plain) && /PATH_QUERY, not PATH$/.test(plain));
  // 독립 검토가 짚은 경계.
  check("H39: a doubled brace in the template is told so instead of 'no row'", /\{access_key — the template doubles the brace: a placeholder is one pair, \{access_key\}/.test(run("/api/{{access_key}}/x", [`'access_key', 'access_key', 'PATH', 'SECRET', None, 'STRING'`])));
  check("H40: the PATH row keyed by the placeholder is named before another row that carries the name on the wire", /id — the row keyed "id" has wire_path "itemId": a placeholder/.test(run("/items/{id}", [`'id', 'itemId', 'PATH', 'CALLER', None, 'STRING'`, `'parent', 'id', 'QUERY', 'CALLER', None, 'STRING'`])));
  const dictRows = requestRowsOf(`ROWS = [\n    {'key': 'access_key', 'wire_path': '{access_key}', 'location': 'PATH', 'value_source': 'SECRET'},\n    {"key": "kind", "wire_path": "kind",\n     "location": "PATH", "value_source": "LITERAL", "value": "json"},\n    {"key": "out", "wire_path": "/out", "location": "BODY", "value_source": None},\n]\nEXAMPLE = {"note": "{x}"}\n`);
  check("H41: the dict shape is read in either quote, across lines, with a brace inside a string; a row with no source string is no REQUEST row", JSON.stringify(dictRows.map((r) => [r.key, r.wire, r.location, r.source, r.value])) === JSON.stringify([["access_key", "{access_key}", "PATH", "SECRET", ""], ["kind", "kind", "PATH", "LITERAL", "json"]]));
  check("H42: a braced wire name in a dict row gets the braces note, not 'no row'", /access_key — the row keyed "access_key" writes wire_path "\{access_key\}" with the braces/.test(pathPlacementIssues("f.http", "find-x", "/{access_key}/{kind}", ["kind", "{access_key}"], dictRows).join("\n")));
  check("H37: the row reader takes the dict shape, a double-quoted tuple, and passes a row with no location column", JSON.stringify(requestRowsOf(`rows = [{"key": "a", "wire_path": "A", "location": "PATH", "value_source": "LITERAL", "value": "v"}]\nR = [("b", "B", "QUERY", "CALLER", None), ('c', 'C', 'CALLER', None), ('d', '/d', 'STRING', 'x')]`).map((r) => [r.key, r.wire, r.location, r.source, r.value])) === JSON.stringify([["b", "B", "QUERY", "CALLER", ""], ["a", "A", "PATH", "LITERAL", "v"]]));
}

{
  // Read 의 id 형(decks/harness-history): 모델 파일이 쓰는 철자 `uuid.UUID` 로 적은 스키마가 "missing id: UUID" 를 받았고, 같은 줄이
  // 한 세션에 여섯 번까지 돌아왔다. 계약: 모듈을 거쳐 쓴 UUID 는 UUID 이고, 다른 형의 id 는 "없다"가 아니라 그 형으로 말한다.
  const structure = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/backend-domain-structure.ts`).href);
  const { declaredIdType, schemaWritesReadId } = structure;
  check("H38: the id line's type is read whatever follows it, and no id line reads as none", declaredIdType("class XReadResponse(BaseModel):\n    id: str = Field(description='x')\n    name: str\n") === "str" && declaredIdType("    id: uuid.UUID  # key\n") === "uuid.UUID" && declaredIdType("    x_id: UUID\n    name: str\n") === null);
  check("H43: an annotated id is quoted whole, and a prose line that starts with id: is no field", declaredIdType(`    id: Annotated[UUID, Field(description="row id")]\n`) === `Annotated[UUID, Field(description="row id")]` && declaredIdType(`    """\n    id: the row identity a client keys by\n    """\n`) === null && declaredIdType("    id: UUID4 | None = None\n") === "UUID4 | None");
  check("H44: a schema that spells its id through the module carries it; another field's uuid.UUID does not stand in for it", schemaWritesReadId("class XReadResponse(BaseModel):\n    id: uuid.UUID\n") && schemaWritesReadId("    id: UUID\n") && !schemaWritesReadId("class XReadResponse(XBase):\n    owner_id: uuid.UUID\n\ndef _key(row_id: uuid.UUID) -> str: ...\n") && !schemaWritesReadId("    id: str\n"));
}

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);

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

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);

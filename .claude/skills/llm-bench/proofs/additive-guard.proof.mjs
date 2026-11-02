// Unit proof for strict-additive-writes (synthetic tool_call events, no GPU).
// 1-5: the original five cases (import swap / add alongside / shrinking delete /
//      rename sweep / pure import removal). 6-8: the new unwrap rule.
// 이 파일은 세션 스크래치가 아니라 레포 자산이다(2026-08-28 이관) — `make check-harness-proofs`.
// 경로는 이식성을 위해 import.meta.url 과 os.tmpdir() 로 푼다.
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
// 피험자 트리 위치의 단일 진실(env LLM_BENCH_SANDBOX, 기본 sandbox).
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const SB = `${REPO}/${SANDBOX_DIR}`;
const FIXROOT = join(tmpdir(), "llm-bench-proof-fixtures");
const hook = (await import(pathToFileURL(SB + "/.omp/hooks/pre/strict-additive-writes.ts").href)).default;

const handlers = {};
hook({ on: (e, h) => { handlers[e] = h; } });
// replace 형 편집은 **HEAD 에 있던 줄**만 지킨다(세션이 새로 만든 파일·직접 써 넣은 줄은 자기 코드다).
// 그래서 케이스마다 old_string 을 임시 git 저장소의 HEAD 에 커밋해 두고 편집한다 — 훅처럼 그 저장소를 cwd 로 둔다.
const GREPO = join(FIXROOT, "guard-repo");
rmSync(GREPO, { recursive: true, force: true });
mkdirSync(join(GREPO, "backend/app/services"), { recursive: true });
mkdirSync(join(GREPO, "backend/tests"), { recursive: true });
const git = (...a) => execFileSync("git", ["-c", "user.email=p@x", "-c", "user.name=p", ...a], { cwd: GREPO, stdio: "pipe" });
git("init", "-q");
process.chdir(GREPO);
const TRACKED = "backend/app/services/batch.py";
const commitHead = (path, text) => { writeFileSync(join(GREPO, path), text + "\n"); git("add", "-A"); git("commit", "-q", "--allow-empty", "-m", "c"); };
const edit = (old_string, new_string, path = TRACKED, headText = old_string) => {
  if (headText !== null) commitHead(path, headText);
  return handlers.tool_call({ toolName: "edit", input: { path, old_string, new_string } }, {});
};

let bad = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) bad++; };

// 1. import swap -> BLOCK
check("1 import swap BLOCK", edit("from app.models.user import User", "from app.models.notice import Notice")?.block === true);
// 2. import added alongside -> pass
check("2 add alongside pass", edit("from app.models.user import User", "from app.models.user import User\nfrom app.models.notice import Notice") === undefined);
// 3. shrinking bulk delete (10 -> 1 lines)
// 2026-10-31 기대 변경(BLOCK → pass): 블록 삭제 판정 (c) 를 걷어냈다 — r6~r11 셀 42개 21회 발화가 전부 자기 중복 블록 삭제 오탐.
check("3 shrink delete pass", edit(Array.from({length:10},(_,i)=>`line_${i} = compute_${i}()`).join("\n"), "line_0 = compute_0()") === undefined);
// 4. same-size wholesale modification (rename sweep) -> pass
check("4 rename sweep pass", edit(Array.from({length:10},(_,i)=>`old_${i} = calc_${i}()`).join("\n"), Array.from({length:10},(_,i)=>`new_${i} = calc_${i}()`).join("\n")) === undefined);
// 5. pure import removal (no new import) -> pass
check("5 pure removal pass", edit("import unused_module\nx = 1", "x = 1") === undefined);

const wrappedNew = "async def create(self, data):\n    async with self.session.begin():\n        obj = Batch(**data)";
const unwrappedNew = "async def create(self, data):\n    obj = Batch(**data)";
// 5b. 이웃 import 가 남는 import 삭제는 교체가 아니다 -> pass (실측: edit.mode replace 셀에서 lint 수정이 막혔다)
check("5b import removal with neighbours kept pass", edit("from datetime import UTC, datetime\nfrom uuid import uuid4\n\nimport pytest", "from datetime import UTC, datetime\n\nimport pytest") === undefined);
// 5c. 세션이 새로 만든 파일(HEAD 에 없음)은 대상이 아니다 -> 교체도 pass
check("5c untracked new file pass", edit("from app.models.user import User", "from app.models.notice import Notice", "backend/app/services/zz_untracked_new.py", null) === undefined);
// 5f. 기존 파일이라도 세션이 써 넣은 래퍼(HEAD 에 없는 줄)를 걷어내는 편집은 pass — 실측: 자기가 넣은 중첩 begin() 을 못 지워 TO
check("5f unwrap of a line not at HEAD pass", edit(wrappedNew, unwrappedNew, TRACKED, "async def create(self, data):\n    obj = Batch(**data)") === undefined);
// 5g. 같은 편집이라도 그 래퍼가 HEAD 에 있던 줄이면 BLOCK
check("5g unwrap of a HEAD line BLOCK", edit(wrappedNew, unwrappedNew)?.block === true);
// 5d. 테스트 파일의 import 교체 -> pass (hashline 분기와 같은 제외)
check("5d test file import swap pass", edit("from app.models.user import User", "from app.models.notice import Notice", "backend/tests/conftest.py") === undefined);
// 5e. 추적 파일에서 import 를 지우고 다른 import 를 새로 넣으면 여전히 교체 -> BLOCK
check("5e removal plus a new import BLOCK", edit("from datetime import UTC\nfrom uuid import uuid4", "from datetime import UTC\nfrom app.models.notice import Notice")?.block === true);

// 6. unwrap: context manager line removed, body survives -> BLOCK (measured v2 cell #2 class)
const wrapped = "async def create(self, data):\n    async with self.session.begin():\n        obj = Batch(**data)\n        self.session.add(obj)\n        return obj";
const unwrapped = "async def create(self, data):\n    obj = Batch(**data)\n    self.session.add(obj)\n    return obj";
check("6 unwrap BLOCK", edit(wrapped, unwrapped)?.block === true);
// 7. adding a wrapper around existing code -> pass
check("7 wrap-add pass", edit(unwrapped, wrapped) === undefined);
// 8. replacing wrapper AND body together (nothing survives) -> not the unwrap class -> pass
check("8 full replace pass", edit("with lock:\n    do_old()", "run_new_thing()") === undefined);

// 9-13: omp 18 patch-form cases (measured grammar: PUT N.: replace / PUT N+k@: insert)
const FIX = join(FIXROOT, "addfix");
rmSync(FIX, { recursive: true, force: true });
mkdirSync(FIX + "/backend/app/dependencies", { recursive: true });
mkdirSync(FIX + "/backend/app/services", { recursive: true });
writeFileSync(FIX + "/backend/app/dependencies/services.py",
  "from app.services.user import UserService\nx = 1\nUserServiceDep = Annotated[UserService, Depends(get_user_service)]\n");
writeFileSync(FIX + "/backend/app/services/other.py",
  "from app.models.user import User\ny = 2\nplain = 3\n");
process.chdir(FIX);
const pedit = (path, input) => handlers.tool_call({ toolName: "edit", input: { path, input } }, {});
check("9 patch replace of watched import BLOCK",
  pedit("backend/app/dependencies/services.py", "[backend/app/dependencies/services.py#AAAA]\nPUT 1.:\n+from app.services.notice import NoticeService")?.block === true);
check("10 patch insert alongside pass",
  pedit("backend/app/dependencies/services.py", "[backend/app/dependencies/services.py#AAAA]\nPUT 1+1@:\n+from app.services.notice import NoticeService") === undefined);
check("11 patch replace retaining the line pass",
  pedit("backend/app/dependencies/services.py", "[backend/app/dependencies/services.py#AAAA]\nPUT 1.:\n+from app.services.user import UserService\n+from app.services.notice import NoticeService") === undefined);
check("12 patch replace of plain line pass",
  pedit("backend/app/services/other.py", "[backend/app/services/other.py#AAAA]\nPUT 3.:\n+plain = 4") === undefined);
check("13 patch import swap in unwatched file BLOCK",
  pedit("backend/app/services/other.py", "[backend/app/services/other.py#AAAA]\nPUT 1.:\n+from app.models.notice import Notice")?.block === true);
check("14 patch Dep-alias replace BLOCK",
  pedit("backend/app/dependencies/services.py", "[backend/app/dependencies/services.py#AAAA]\nPUT 3.:\n+NoticeServiceDep = Annotated[NoticeService, Depends(get_notice_service)]")?.block === true);

// 15-19: universal sibling-swap boundary (no path list, no framework idiom)
writeFileSync(FIX + "/backend/app/services/generic.py",
  "app.state.user_service = UserService(session)\nx = 1\nresult = compute(y)\napp.mount(user_admin)\n");
check("15 sibling swap (2 identifier pairs) in unwatched file BLOCK",
  pedit("backend/app/services/generic.py", "[backend/app/services/generic.py#AAAA]\nPUT 1.:\n+app.state.notice_service = NoticeService(session)")?.block === true);
check("15b sibling swap retained-elsewhere line updated in place",
  pedit("backend/app/services/generic.py", "[backend/app/services/generic.py#AAAA]\nPUT 1.:\n+app.state.user_service = UserService(session, cache)") === undefined);
check("16 value modification pass",
  pedit("backend/app/services/generic.py", "[backend/app/services/generic.py#AAAA]\nPUT 2.:\n+x = 2") === undefined);
check("17 single-identifier change pass",
  pedit("backend/app/services/generic.py", "[backend/app/services/generic.py#AAAA]\nPUT 3.:\n+result = compute(z)") === undefined);
check("18 sibling swap retained alongside pass",
  pedit("backend/app/services/generic.py", "[backend/app/services/generic.py#AAAA]\nPUT 1.:\n+self.registry.register(UserHandler)\n+self.registry.register(NoticeHandler)") === undefined);
check("19 등록 줄(mount) 교체는 BLOCK — 레지스트리 항목이 사라진다(2026-08-28 회귀 근거)",
  pedit("backend/app/services/generic.py", "[backend/app/services/generic.py#AAAA]\nPUT 4.:\n+configure_admin_mounts(app)")?.block === true);
check("19b 비등록 줄의 형태 변경 재작성은 통과",
  pedit("backend/app/services/generic.py", "[backend/app/services/generic.py#AAAA]\nPUT 3.:\n+result = compute_v2(y)") === undefined);

// 20-21: intent protocol — a declared replacement passes; the marker is edit-scoped
check("20 declared replace intent passes",
  pedit("backend/app/dependencies/services.py", "[backend/app/dependencies/services.py#AAAA]\nPUT 1.:\n+from app.services.notice import NoticeService\n+# intent: replace") === undefined);
check("21 undeclared sibling swap still blocked",
  pedit("backend/app/services/generic.py", "[backend/app/services/generic.py#AAAA]\nPUT 1.:\n+app.state.notice_service = NoticeService(session)")?.block === true);

// 23-24: fail-open — the guard must never crash the edit (EISDIR class, measured)
check("23 empty path fail-open",
  pedit("", "[x#AAAA]\nPUT 1.:\n+whatever") === undefined);
check("24 directory path fail-open",
  pedit("backend/app", "[backend/app#AAAA]\nPUT 1.:\n+whatever") === undefined);

// 25-26: '+' 접두 없는 PUT 본문(2026-08-28 배포 셀 실측 형식) — 같은 규칙이 걸려야 한다
writeFileSync(FIX + "/backend/app/main.py",
  "from app.routers import auth, batch, user\nx = 1\napi_router.include_router(user.router)\n");
check("25 접두 없는 교체형 형제치환 BLOCK",
  pedit("backend/app/main.py", "[backend/app/main.py#0D77]\nPUT 3:\napi_router.include_router(notice.router)")?.block === true);
check("26 접두 없는 삽입형은 통과",
  pedit("backend/app/main.py", "[backend/app/main.py#0D77]\nPUT 3+1@:\napi_router.include_router(notice.router)") === undefined);

// 27-33: 이 가드가 실제로 도는 경로들 — 전수 점검(2026-08-30)에서 편집 2,923건 중 2,670건이
// fail-open 으로 빠져 무동작이었다(path 없음 2,230 / 내용 태그 440). 문법에도 두 구멍이 있었다:
// 범위 교체 `PUT N.=M:` 1,109건, 삭제 `CUT` 154건.
writeFileSync(FIX + "/backend/app/main.py",
  "from app.routers import auth, batch, user\nx = 1\napi_router.include_router(user.router)\napi_router.include_router(batch.router)\n");
const pedit2 = (input, path) => handlers.tool_call({ toolName: "edit", input: path === undefined ? { input } : { path, input } }, {});

check("27 path 없이 헤더만 있어도 등록 줄 교체 BLOCK",
  pedit2("[backend/app/main.py#AB12]\nPUT 3:\napi_router.include_router(notice.router)")?.block === true);
check("28 내용 태그가 붙은 path 도 동일하게 BLOCK",
  pedit2("PUT 3:\napi_router.include_router(notice.router)", "backend/app/main.py#AB12")?.block === true);
check("29 범위 교체(PUT N.=M:)가 등록 줄을 삼키면 BLOCK",
  pedit2("[backend/app/main.py#AB12]\nPUT 3.=4:\napi_router.include_router(notice.router)")?.block === true);
check("30 CUT 으로 import 줄 삭제 BLOCK",
  pedit2("[backend/app/main.py#AB12]\nCUT 1")?.block === true);
check("31 CUT 으로 평범한 줄 삭제는 통과",
  pedit2("[backend/app/main.py#AB12]\nCUT 2") === undefined);
check("32 의도 선언은 범위 교체도 통과",
  pedit2("[backend/app/main.py#AB12]\n# intent: replace\nPUT 3.=4:\napi_router.include_router(notice.router)") === undefined);
check("33 읽을 수 없는 경로는 여전히 fail-open(던지지 않는다)",
  pedit2("PUT 1:\nx", "/nonexistent/dir/") === undefined);

// 34-35: write 경로에도 내용 태그가 붙어 올 수 있다. 벗기지 않으면 확장자 판정이 빗나가
// 통째 덮어쓰기가 조용히 통과한다(가드가 있는데 아무 일도 안 하는 그 상태).
// 2026-10-30 기대 변경: write·`>` 도 HEAD 에 있던 줄만 지킨다 — 그래서 big.py 를 HEAD 에 커밋해 둔다(예전에는 작업 파일 기준).
writeFileSync(FIX + "/backend/app/services/big.py",
  Array.from({ length: 20 }, (_, i) => `line_${i} = compute_${i}()`).join("\n") + "\n");
process.chdir(GREPO); // HEAD 판정은 git 저장소 안에서만 된다 — 35h 뒤에 FIX 로 돌아간다
commitHead("backend/app/services/big.py", Array.from({ length: 20 }, (_, i) => `line_${i} = compute_${i}()`).join("\n"));
const pwrite = (path, content) => handlers.tool_call({ toolName: "write", input: { path, content } }, {});
check("34 태그 붙은 write 경로도 통째 덮어쓰기 BLOCK",
  pwrite("backend/app/services/big.py#0D77", "x = 1\n")?.block === true);
check("35 기존 내용을 유지한 write 는 통과",
  pwrite("backend/app/services/big.py#0D77",
    Array.from({ length: 20 }, (_, i) => `line_${i} = compute_${i}()`).join("\n") + "\nline_20 = compute_20()\n") === undefined);

// 35b-35g (2026-10-30, 셀 32개 진단): 세션이 만든 파일은 자기 작업이다 — write·`>` 차단 7건이 전부 그런 파일이었다.
// 반대로 eval 의 open(…, "w") 는 이 가드가 보지 않아 HEAD 파일 덮어쓰기가 두 번 새었다.
writeFileSync(join(GREPO, "backend/app/services/zz_new.py"), Array.from({ length: 20 }, (_, i) => `n_${i} = 1`).join("\n") + "\n");
check("35b write over a file this session created (not at HEAD) passes",
  pwrite("backend/app/services/zz_new.py", "x = 1\n") === undefined);
const bash = (command) => handlers.tool_call({ toolName: "bash", input: { command } }, {});
const evalc = (code) => handlers.tool_call({ toolName: "eval", input: { code } }, {});
check("35c `>` over a session-created file passes", bash("cat > backend/app/services/zz_new.py <<'EOF'\nx = 1\nEOF") === undefined);
check("35d `>` over a committed file BLOCK", bash("echo x > backend/app/services/big.py")?.block === true);
check("35e eval open(path, 'w') over a committed file BLOCK and names the edit tool",
  /edit tool/.test(evalc("open('backend/app/services/big.py', 'w').write('x')")?.reason ?? ""));
check("35f eval write_text over a session-created file passes",
  evalc("Path('backend/app/services/zz_new.py').write_text('x')") === undefined);
check("35g extending a one-line import list (legacy edit) passes",
  edit("from app.models.user import User, Role", "from app.models.user import User, Role, Group") === undefined);
check("35h removing a debug try: wrapper in a test file passes",
  edit("try:\n    assert run() == 1\nexcept Exception:\n    raise", "assert run() == 1", "backend/tests/test_zz.py") === undefined);
// 35i (decks/harness-history): `try:` 는 HEAD 의 다른 자리에도 흔하다 — 이 세션이 앱 코드에 넣은 디버그 `try:` 를 걷어내는 편집이
// 7회 모두 막혔고 모델은 셸 덮어쓰기로 우회했다. 래퍼는 HEAD 에서 감싼 첫 줄과 붙어 있을 때만 기존 래퍼다.
check("35i removing a session-added try: in an app file whose HEAD has try: elsewhere passes",
  edit("try:\n    obj = Batch(**data)\nexcept Exception:\n    raise", "obj = Batch(**data)", TRACKED,
    "def other():\n    try:\n        run()\n    except Exception:\n        raise\nobj = Batch(**data)") === undefined);
check("35j the same unwrap when HEAD wraps that very line still BLOCKs",
  edit("try:\n    obj = Batch(**data)\nexcept Exception:\n    raise", "obj = Batch(**data)", TRACKED,
    "try:\n    obj = Batch(**data)\nexcept Exception:\n    raise")?.block === true);
process.chdir(FIX);

// 37-43: 판정은 "같은가"가 아니라 "잃었는가"다. 한 줄짜리 import 목록에 이름을 더하려면 그 줄을
// 고칠 수밖에 없으므로, 글자 동일성을 요구하면 정당한 배선이 통째로 막힌다 — 실측(2026-08-30)에서
// 세션이 라우터 등록 단계에서 갇혔고, 안내문("나란히 추가하라")은 실행 불가능한 지시였다.
writeFileSync(FIX + "/backend/app/main.py",
  "from app.routers import agent, agent_library, auth, batch, component, health, integration, library, llm, user\napi_router.include_router(user.router)\napi_router.include_router(batch.router)\n");
const wire = (input) => handlers.tool_call({ toolName: "edit", input: { input } }, {});
const M = "backend/app/main.py";

check("37 import 목록에 이름 추가는 통과(범위형)",
  wire(`[${M}#A]\nPUT 1.=1:\nfrom app.routers import agent, agent_library, auth, batch, component, health, integration, library, llm, notice, user`) === undefined);
check("38 import 목록에 이름 추가는 통과(단일행형)",
  wire(`[${M}#A]\nPUT 1:\nfrom app.routers import agent, agent_library, auth, batch, component, health, integration, library, llm, notice, user`) === undefined);
check("39 등록 줄 삽입은 통과",
  wire(`[${M}#A]\nPUT 2+1@:\napi_router.include_router(notice.router)`) === undefined);
check("40 등록 대상 바꿔치기는 BLOCK(user.router 가 사라진다)",
  wire(`[${M}#A]\nPUT 2.=2:\napi_router.include_router(notice.router)`)?.block === true);
check("41 import 목록 축소는 BLOCK",
  wire(`[${M}#A]\nPUT 1.=1:\nfrom app.routers import notice`)?.block === true);
check("42 CUT 으로 등록 줄 삭제는 BLOCK",
  wire(`[${M}#A]\nCUT 2`)?.block === true);
check("43 의도 선언이면 교체도 통과",
  wire(`[${M}#A]\n# intent: replace\nPUT 2.=2:\napi_router.include_router(notice.router)`) === undefined);


// 44-50: 판정은 "이 줄이 등록인가"가 아니라 "이 항목이 편집 뒤에도 남는가"다(2026-08-30 재정립).
// 실측된 세 충돌을 그대로 케이스로 박는다 — 셋 다 잃는 것이 없는데 막혀서 세션이 갇혔다.
writeFileSync(FIX + "/backend/app/main.py",
  "from app.routers import agent, agent_library, auth, batch, component, health, integration, library, llm, user\n"
  + "api_router.include_router(health.router)\n"       // 2행: 실수로 위쪽에 낀 중복 등록
  + "x = 1\n"
  + "api_router.include_router(user.router)\n"
  + "api_router.include_router(health.router)\n");     // 5행: 제자리 등록
check("44 중복 등록 삭제는 통과(같은 항목이 5행에 남는다)",
  wire(`[${M}#A]\nCUT 2`) === undefined);
check("45 마지막 하나 삭제는 BLOCK(user 가 사라진다)",
  wire(`[${M}#A]\nCUT 4`)?.block === true);
check("46 같은 패치 안의 이동은 통과(CUT + 아래에 다시 등록)",
  wire(`[${M}#A]\nCUT 4\nPUT 5+1@:\napi_router.include_router(user.router)`) === undefined);
check("47 import 목록에 글자가 남아도 등록 소실은 BLOCK(형태를 구분한다)",
  wire(`[${M}#A]\nPUT 4.=4:\napi_router.include_router(notice.router)`)?.block === true);

// 테스트 파일: import 가 사라지면 수집 단계에서 즉시 터진다 — 조용한 손실이 아니므로 가드 대상이 아니다.
mkdirSync(FIX + "/backend/tests/services", { recursive: true });
writeFileSync(FIX + "/backend/tests/services/test_notice.py",
  "import pytest\nfrom app.core.exceptions import NotFoundError\nfrom app.services.notice import NoticeService\n\ndef test_x():\n    pass\n");
const T = "backend/tests/services/test_notice.py";
check("48 테스트 파일의 import 교체는 통과(수집에서 터지는 손실)",
  wire(`[${T}#A]\nPUT 2.=2:\nfrom sqlalchemy import select, update`) === undefined);
check("49 테스트 파일의 import 삭제도 통과",
  wire(`[${T}#A]\nCUT 2`) === undefined);
check("50 app 트리에서는 같은 편집이 그대로 BLOCK",
  wire(`[${M}#A]\nPUT 1.=1:\nfrom sqlalchemy import select`)?.block === true);

process.exit(bad ? 1 : 0);

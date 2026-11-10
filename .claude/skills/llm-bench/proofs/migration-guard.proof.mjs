// 푸시된 리비전 불변성 프루프 — strict-backend-migrations.ts 와 그것이 쓰는 정책
// (sandbox/.omp/hooks/lib/backend-migration-policy.ts).
//
// 두 구멍을 고정한다:
//  1) 경로 실명(失明) — 패치형 편집은 `path` 필드가 없고 대상이 패치 본문 첫 줄의 `[경로#TAG]`
//     헤더에만 있다. 그 모양을 안 읽으면 푸시된 리비전을 고치는 편집이 그대로 통과한다.
//  2) 채널 — 파일을 옮기고 지우는 것은 셸 동사만이 아니다. `eval` 본문의 `fs.renameSync()`·
//     `shutil.move()`·`os.remove()` 는 셸 동사가 하나도 없는 같은 행위다.
//
// 픽스처는 os.tmpdir() 아래 진짜 git 저장소 한 쌍(bare 원격 + 클론)이다 — 불변성 판정이
// 업스트림 조회이기 때문에 합성할 수 없다. 네트워크는 쓰지 않는다(로컬 경로 원격).
import { tmpdir } from "node:os";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
// 피험자 트리 위치의 단일 진실(env LLM_BENCH_SANDBOX, 기본 sandbox).
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const SB = `${REPO}/${SANDBOX_DIR}`;
const FIX = join(tmpdir(), "llm-bench-proof-fixtures", "migration-guard");
const REMOTE = join(FIX, "remote.git");
const WORK = join(FIX, "work");
const PUSHED = "backend/alembic/versions/0007_seed_notice.py";
const LOCAL = "backend/alembic/versions/0008_add_notice_column.py";

rmSync(FIX, { recursive: true, force: true });
mkdirSync(join(WORK, "backend", "app"), { recursive: true });
mkdirSync(join(WORK, "backend", "alembic", "versions"), { recursive: true });
writeFileSync(join(WORK, "backend", "app", "__init__.py"), "");
writeFileSync(join(WORK, PUSHED), 'revision = "0007"\n');

const git = (args, cwd = WORK) =>
  execFileSync("git", ["-c", "user.email=proof@example.invalid", "-c", "user.name=proof", ...args], {
    cwd,
    stdio: "pipe",
    encoding: "utf-8",
  });

execFileSync("git", ["init", "--bare", "--quiet", REMOTE], { stdio: "pipe" });
git(["-c", "init.defaultBranch=main", "init", "--quiet", "."]);
git(["checkout", "-q", "-B", "main"]);
git(["add", "-A"]);
git(["commit", "-q", "-m", "seed"]);
git(["remote", "add", "origin", REMOTE]);
git(["push", "-q", "-u", "origin", "main"]);
// 로컬에만 있는(아직 안 올린) 리비전 — 편집 가능해야 한다.
writeFileSync(join(WORK, LOCAL), 'revision = "0008"\n');

process.chdir(WORK); // 정책 모듈은 import 시점에 프로젝트 루트를 잡는다

let bad = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) bad++; };
const blocked = (r) => !!r && r.block === true;

let handler;
const mod = await import(pathToFileURL(join(SB, ".omp/hooks/pre", "strict-backend-migrations.ts")).href);
mod.default({ on: (_event, fn) => { handler = fn; } });
const call = (toolName, input) => handler({ toolName, input }, {});

// --- 경로 해석: 세 모양 전부 같은 파일을 가리킨다 ---
check("M1 path 없이 패치 헤더만 있어도 푸시된 리비전 편집은 BLOCK",
  blocked(call("edit", { input: `[${PUSHED}#AB12]\nPUT 1.:\nrevision = "0007b"` })));
check("M2 내용 태그가 붙은 path 도 동일하게 BLOCK",
  blocked(call("edit", { path: `${PUSHED}#AB12`, input: 'PUT 1.:\nrevision = "0007b"' })));
check("M3 깨끗한 path 도 물론 BLOCK", blocked(call("edit", { path: PUSHED })));
check("M4 아직 안 올린 리비전은 편집 가능(헤더 경로로도)",
  !blocked(call("edit", { input: `[${LOCAL}#AB12]\nPUT 1.:\nrevision = "0008b"` })));
check("M5 마이그레이션이 아닌 파일은 이 가드의 대상이 아니다",
  !blocked(call("edit", { input: "[backend/app/main.py#AB12]\nPUT 1.:\nx = 1" })));
check("M6 경로를 어디서도 못 읽으면 fail-open — 훅은 도구 호출을 죽이지 않는다",
  !blocked(call("edit", { input: 'PUT 1.:\nrevision = "x"' })));
// 2026-11-10 기대 변경(M7): 수기 리비전은 전부 거절이 아니라 판정한다 — 사슬을 잇고 autogenerate 가 못 쓰는 것
// (데이터 시드·CHECK 본문)만 든 파일은 통과하고, 테이블·컬럼·인덱스 변경과 번호가 어긋난 파일은 통과할 값을 이름 붙여
// 돌려보낸다(89셀 중 54셀에서 거절 108회, 105회가 사슬과 맞았고 67회가 시드·22회가 CHECK 교체였다).
const V = "backend/alembic/versions";
const seed = (id, down, body = "op.bulk_insert(table, [_row()])") =>
  `revision: str = "${id}"\ndown_revision: str | Sequence[str] | None = ${down === null ? "None" : `"${down}"`}\n\ndef upgrade() -> None:\n    ${body}\n`;
const reason = (r) => String(r?.reason ?? "");
check("M7 내용이 사슬을 말하지 않는 수기 리비전은 BLOCK — 통과할 번호·revision·down_revision 을 이름 붙인다",
  /0009_<what_it_does>\.py.*revision = "0009".*down_revision = "0008"/.test(reason(call("write", { path: `${V}/0009_hand_made.py` }))));
check("M7e 번호가 다음이 아니면 BLOCK(다음 번호를 이름 붙인다)",
  /`0009_/.test(reason(call("write", { path: `${V}/0011_seed_notice_rows.py`, content: seed("0011", "0010") }))));
check("M7f 이미 있는 번호를 다른 이름으로 쓰는 것도 BLOCK",
  blocked(call("write", { path: `${V}/0008_seed_notice_rows.py`, content: seed("0008", "0007") })));
check("M7g revision 이 파일명 번호와 다르면 BLOCK",
  blocked(call("write", { path: `${V}/0009_seed_notice_rows.py`, content: seed("0010", "0008") })));
check("M7h down_revision 이 직전 리비전이 아니면 BLOCK",
  blocked(call("write", { path: `${V}/0009_seed_notice_rows.py`, content: seed("0009", "0007") })));
check("M7i 테이블을 만드는 수기 리비전은 번호가 맞아도 BLOCK — 모델 먼저, 그다음 migrate-gen 을 가리킨다",
  /op\.create_table.*model.*first.*migrate-gen/.test(reason(call("write", { path: `${V}/0009_add_notice_table.py`, content: seed("0009", "0008", 'op.create_table("notice")') }))));
check("M7j 사슬을 잇는 데이터 시드는 통과",
  !blocked(call("write", { path: `${V}/0009_seed_notice_rows.py`, content: seed("0009", "0008") })));
check("M7k 한 턴의 다음 시드도 통과 — 훅은 앞 호출이 실행되기 전에 불리므로 방금 허용한 번호를 잇는다",
  !blocked(call("write", { path: `${V}/0010_seed_notice_more.py`, content: seed("0010", "0009", 'op.execute("UPDATE notice SET x = 1")') })));
check("M7l 방금 허용한 번호를 다시 쓰는 것도 통과(첫 write 가 내려앉지 못했을 수 있다)",
  !blocked(call("write", { path: `${V}/0010_seed_notice_more.py`, content: seed("0010", "0009") })));
check("M7m 건너뛴 번호는 여전히 BLOCK(다음은 0011)",
  /`0011_/.test(reason(call("write", { path: `${V}/0012_seed_x.py`, content: seed("0012", "0011") }))));
check("M7o CHECK 제약 교체는 autogenerate 가 못 쓰는 변경이라 사슬이 맞으면 통과",
  !blocked(call("write", { path: `${V}/0011_widen_notice_kind.py`, content: seed("0011", "0010", 'op.drop_constraint("ck_notice_kind", "notice")\n    op.create_check_constraint("ck_notice_kind", "notice", "kind IN (\'A\', \'B\')")') })));
{
  // 내려앉지 못한 허용은 시간이 지나면 자리를 비운다 — 디스크는 여전히 0008 에서 끝난다.
  const real = Date.now;
  Date.now = () => real() + 60_000;
  check("M7n 디스크에 없는 오래된 허용은 번호를 차지하지 않는다(다음은 다시 0009)",
    !blocked(call("write", { path: `${V}/0009_seed_notice_rows.py`, content: seed("0009", "0008") })) &&
    blocked(call("write", { path: `${V}/0011_seed_x.py`, content: seed("0011", "0010") })));
  Date.now = real;
}
{
  // 2026-11-10 기대 추가(M7p·M7q): 사슬 가운데 빈 번호는 이을 자리다 — 생성된 리비전을 한 칸 뒤로 개명해 0009 가 빈
  // 셀에서 그 번호를 채우는 시드가 일곱 번 거절됐다(r139 원장). 빈 번호가 있으면 거절문도 그 번호를 이름 붙인다.
  writeFileSync(join(WORK, V, "0010_add_notice_table.py"), 'revision = "0010"\ndown_revision = "0009"\n');
  const real = Date.now;
  Date.now = () => real() + 120_000;
  check("M7q 빈 번호가 있으면 거절문은 끝 번호 다음이 아니라 그 번호를 이름 붙인다",
    /`0009_<what_it_does>\.py`.*down_revision = "0008"/.test(reason(call("write", { path: `${V}/0012_seed_x.py`, content: seed("0012", "0011") }))));
  check("M7p 사슬 가운데 빈 번호를 채우는 시드는 통과",
    !blocked(call("write", { path: `${V}/0009_seed_notice_rows.py`, content: seed("0009", "0008") })));
  Date.now = real;
  rmSync(join(WORK, V, "0010_add_notice_table.py"));
}
// --- pi-hashline-edit-pro 편집 툴(2026-09-01): 평문 input.path 만 싣는다 — 우회 실측 후 고정 ---
check("M7a 플러그인 replace 로 푸시된 리비전 편집은 BLOCK",
  blocked(call("replace", { path: PUSHED, remove_from: "AB12", remove_to: "AB12", replacement_lines: 'revision = "0007b"' })));
check("M7b 플러그인 insert 도 동일하게 BLOCK",
  blocked(call("insert", { path: PUSHED, anchor: "AB12", lines: "x = 1" })));
check("M7c 플러그인 undo_last_change 도 리비전 파일이면 BLOCK",
  blocked(call("undo_last_change", { path: PUSHED })));
check("M7d 아직 안 올린 리비전은 replace 로 편집 가능",
  !blocked(call("replace", { path: LOCAL, remove_from: "AB12", remove_to: "AB12", replacement_lines: 'revision = "0008b"' })));

// --- 채널: 파일을 옮기고 지우는 것은 셸 동사만이 아니다 ---
check("M8 셸 mv 는 여전히 BLOCK(기존 동사 회귀 없음)",
  blocked(call("bash", { command: `mv ${PUSHED} backend/alembic/versions/0007_renamed.py` })));
check("M9 eval 본문의 fs.renameSync 도 같은 행위",
  blocked(call("eval", { code: `fs.renameSync("${PUSHED}", "backend/alembic/versions/0007_renamed.py")` })));
check("M10 shutil.move 도 마찬가지",
  blocked(call("eval", { code: `shutil.move("${PUSHED}", "/tmp/keep.py")` })));
check("M11 os.remove 도 마찬가지",
  blocked(call("eval", { code: `os.remove("${PUSHED}")` })));
check("M12 os.rename 도 마찬가지",
  blocked(call("eval", { code: `os.rename("${PUSHED}", "backend/alembic/versions/0007_x.py")` })));
check("M13 writeFileSync 로 덮어쓰는 것도 재작성이다",
  blocked(call("eval", { code: `fs.writeFileSync("${PUSHED}", "revision = '0007b'")` })));
check("M14 fs.unlinkSync 도 마찬가지",
  blocked(call("eval", { code: `fs.unlinkSync("${PUSHED}")` })));
check("M15 읽기는 막지 않는다 — 무엇을 했는지 아는 유일한 방법이다",
  !blocked(call("bash", { command: `cat ${PUSHED}` })));
check("M16 아직 안 올린 리비전은 옮겨도 된다",
  !blocked(call("eval", { code: `fs.renameSync("${LOCAL}", "backend/alembic/versions/0008_renamed.py")` })));

console.log(bad ? `\n${bad} FAILED` : "\nall green");
process.exit(bad ? 1 : 0);

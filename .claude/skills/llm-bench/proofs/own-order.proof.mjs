// 목록 자체 순서 단언 프루프(2026-12-02, 하네스 루프). 근거: 불리언 열을 `.asc()` 로 넘겨 "참인 행 먼저" 요구를 거꾸로 낸
// 세션이 게이트 초록으로 닫혔다 — 자기 테스트에 순서 단언이 없었다. 같은 요구로 쓰인 목록 37개를 되돌려 보면, 리포지토리
// 테스트가 정렬 없는 호출의 순서를 단언한 35개는 방향이 전부 맞았다.
// 계약: 기본 순서가 선두를 고르면(내림차순 항, 불리언 열) 리포지토리 테스트가 정렬 없는 호출의 순서를 단언해야 한다.
// 검사는 어느 방향이 옳은지 말하지 않는다 — 지금 코드가 어느 행을 앞에 두는지와, 그것을 단언하는 테스트가 없다는 것만 말한다.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const { SANDBOX_DIR } = await import(pathToFileURL(REPO + "/.claude/hooks/lib/sandbox.ts").href);
const { ownOrders, booleanColumns, lead, assertsOrder, ownOrderIssues } = await import(
  pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/backend-own-order.ts`).href
);

let failures = 0;
const check = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures++; };

const MODEL = `class FlagMixin:\n    hidden: Mapped[bool] = mapped_column(default=False)\n\n\nclass Thing(FlagMixin, Base):\n    __tablename__ = "thing"\n    id: Mapped[UUID] = mapped_column(primary_key=True)\n    code: Mapped[str]\n    pinned: Mapped[bool] = mapped_column(default=False)\n    seen_at: Mapped[datetime | None]\n`;
const repo = (terms) => `class ThingRepository:\n    async def get(self, thing_id):\n        return None\n\n    async def list(self, sort=None, order="asc"):\n        query = ordered(\n            _apply_filters(select(Thing), None),\n            Thing,\n            sort,\n            order,\n            ${terms.join(",\n            ")},\n        )\n        return list((await self.session.execute(query)).scalars().all())\n`;
const booleans = booleanColumns([MODEL]);
const leadOf = (...terms) => lead(ownOrders(repo(terms))[0].terms, booleans);

{
  const [order] = ownOrders(repo(["Thing.pinned.desc()", "Thing.id"]));
  check("O1: the default handed to ordered() is read with its method, across lines", order.method === "list" && order.terms.join("|") === "Thing.pinned.desc()|Thing.id");
  check("O2: the definition of ordered() itself is no call", ownOrders("def ordered(query, model, sort, order, *default):\n    return query\n").length === 0);
  check("O3: a boolean column is known from the model, and from a class it inherits", booleans.has("Thing.pinned") && booleans.has("Thing.hidden") && !booleans.has("Thing.code"));
}

{
  check("O4: an ascending boolean returns the rows where it is false first", /`pinned` is false before the rows where it is true/.test(leadOf("Thing.pinned.asc()", "Thing.id")?.does ?? ""));
  check("O5: the bare boolean column is the same choice", /is false before/.test(leadOf("Thing.pinned", "Thing.id")?.does ?? ""));
  check("O6: a descending boolean returns the rows where it is true first", /`hidden` is true before the rows where it is false/.test(leadOf("Thing.hidden.desc()", "Thing.id")?.does ?? ""));
  check("O7: a descending column is a choice whatever its type", /largest `seen_at` first/.test(leadOf("Thing.seen_at.desc()", "Thing.id")?.does ?? "") && /largest `code` first/.test(leadOf("desc(Thing.code)")?.does ?? ""));
  check("O8: plain ascending columns choose nothing, spelled bare or with .asc()", leadOf("Thing.code", "Thing.id") === null && leadOf("Thing.code.asc()", "Thing.id.asc()") === null);
  check("O9: a later term is still the list's choice", /is false before/.test(leadOf("Thing.code", "Thing.pinned")?.does ?? ""));
  check("O10: a branching expression decides who leads; a plain function of a column does not", leadOf("case((Thing.code == 'a', 0), else_=1)", "Thing.id") !== null && leadOf("func.lower(Thing.code)", "Thing.id") === null);
  const asc = leadOf("Thing.pinned.asc()");
  const desc = leadOf("Thing.pinned.desc()");
  check("O11: the sentence states what the code does, never which way is right", !/should|must|wrong|correct/i.test(`${asc?.does} ${desc?.does}`));
  check("O12: each direction names its own reversal, so neither is the favoured one", /desc/.test(asc?.reverse ?? "") && /drop/.test(desc?.reverse ?? "") && asc?.reverse !== desc?.reverse);
}

{
  // 독립 검토가 짚은 판독 경계(리포지토리 쪽).
  check("O13: a comment between the terms hides nothing, and one with a bracket breaks nothing", ownOrders(repo(["# newest (first)\n            Thing.seen_at.desc()", "Thing.id"]))[0]?.terms.join("|") === "Thing.seen_at.desc()|Thing.id");
  check("O14: a docstring that mentions ordered(...) is no call", ownOrders('class R:\n    async def list(self):\n        """Uses ordered(q, T, sort, order, T.x.desc())."""\n        return []\n').length === 0);
  const nested = "class R:\n    async def list(self, sort=None, order='asc'):\n        def clause():\n            return True\n        return ordered(select(Thing), Thing, sort, order, Thing.pinned)\n";
  check("O15: a nested function before the call does not take the method's place", ownOrders(nested)[0]?.method === "list");
  const builder = "def _apply_filters(query):\n    return query\n\n\nclass R:\n    def _recent(self, sort, order):\n        return ordered(select(Thing), Thing, sort, order, Thing.seen_at.desc())\n\n    async def recent(self, sort=None, order='asc'):\n        return await self.session.execute(self._recent(sort, order))\n\n    async def latest(self):\n        return await self.session.execute(self._recent(None, 'asc'))\n";
  check("O16: an order built in a private method belongs to the public methods that call it", ownOrders(builder)[0]?.methods.join("|") === "recent|latest");
  check("O17: a private builder nothing calls owes nothing - there is no call a test could make", ownOrders("class R:\n    def _recent(self, sort, order):\n        return ordered(select(Thing), Thing, sort, order, Thing.seen_at.desc())\n").length === 0);
  check("O18: a module-level function before the class is not the method", ownOrders("def _apply_filters(query):\n    return query\n\n\n" + repo(["Thing.pinned"]))[0]?.method === "list");
  check("O19: a term that descends without being a plain column still chooses", ["Thing.seen_at.desc().nulls_last()", "sa.desc(Thing.seen_at)", "func.lower(Thing.code).desc()", "self.model.seen_at.desc()"].every((term) => leadOf(term, "Thing.id")?.reverse === null) && leadOf("*DEFAULT") === null);
  const more = booleanColumns(["class Prev(Base):\n    id: Mapped[int]\n\n\nclass Wide(\n    FlagMixin,\n    Base,\n):\n    a: Mapped[Optional[bool]]\n    b: Mapped[None | bool] = mapped_column()\n    c = mapped_column(Boolean, default=False)\n    d: Mapped[dict[str, bool]]\n    # e: Mapped[bool]\n", MODEL]);
  check("O20: optional and typed-by-column booleans are known; a commented one and a mapping of booleans are not", ["Wide.a", "Wide.b", "Wide.c"].every((name) => more.has(name)) && !more.has("Wide.d") && !more.has("Wide.e"));
  check("O21: a base list over several lines keeps the class and its inheritance", more.has("Wide.hidden") && !more.has("Prev.a"));
}

const test = (body) => `"""Thing repository tests."""\n\nimport pytest\n\n\nasync def seed(session):\n    await ThingRepository(session).create(code="a")\n\n\n@pytest.mark.asyncio\nasync def test_list(factory) -> None:\n    """Lists."""\n    async with factory() as session:\n        repo = ThingRepository(session)\n${body}\n`;
{
  check("A1: an index on the bound result is an order assertion", assertsOrder(test("        rows = await repo.list()\n        assert rows[0].code == 'b'"), "list"));
  check("A2: a comparison of the call against a two-item list is one", assertsOrder(test("        assert [row.code for row in await repo.list()] == [\n            'b',\n            'a',\n        ]"), "list"));
  check("A3: a slice of a name derived from the result is one", assertsOrder(test("        rows = await repo.list()\n        codes = [row.code for row in rows]\n        assert set(codes[:2]) == {'b', 'd'}"), "list"));
  check("A4: unpacking fixes positions, so an assert on an unpacked name is one", assertsOrder(test("        first, second = await repo.list()\n        assert first.code == 'b'"), "list"));
  check("A5: a module helper that returns the call counts as the call", assertsOrder(`async def all_rows(session, **kwargs):\n    return await ThingRepository(session).list(**kwargs)\n\n\nasync def test_order(factory) -> None:\n    rows = await all_rows(session)\n    assert rows[0].pinned is True\n`, "list"));
  check("A6: a count or a membership assertion pins no position", !assertsOrder(test("        rows = await repo.list()\n        assert len(rows) == 2\n        assert {row.code for row in rows} == {'a', 'b'}"), "list"));
  check("A7: an order asserted on a sorted call is not the list's own order", !assertsOrder(test("        rows = await repo.list(sort='code', order='desc')\n        assert rows[0].code == 'b'"), "list"));
  check("A8: a one-item list says nothing about order", !assertsOrder(test("        rows = await repo.list()\n        assert [row.code for row in rows] == ['a']"), "list"));
  check("A9: a result bound in one test does not reach an assert in the next", !assertsOrder(test("        rows = await repo.list()\n        assert len(rows) == 1\n\n\nasync def test_other(factory) -> None:\n    rows = await repo.get_many()\n    assert rows[0].code == 'a'"), "list"));
  check("A10: a keyword argument in another call is not an assignment that carries the result", !assertsOrder(test("        rows = await repo.list()\n        await seed_more(session, rows, flag=True)\n        assert flag_count(session) == 2\n        assert len(rows) == 2"), "list"));
  check("A11: a commented-out assertion is none", !assertsOrder(test("        rows = await repo.list()\n        # assert rows[0].code == 'b'\n        assert len(rows) == 2"), "list"));
  // 독립 검토가 짚은 판독 경계(테스트 쪽). 앞의 A2 는 컴프리헨션 안에 괄호가 있어서만 통과했다 — 이 저장소의 자기 테스트가 쓰는 꼴은 아래 A12 다.
  check("A12: a plain comprehension of the result compared with a two-item list is an order assertion", assertsOrder(test("        rows = await repo.list()\n        assert [row.code for row in rows] == [b.code, a.code]"), "list"));
  check("A13: so is a tuple, a literal on the left, and an assert broken over lines", assertsOrder(test("        rows = await repo.list()\n        assert tuple(row.code for row in rows) == ('b', 'a')"), "list") && assertsOrder(test("        rows = await repo.list()\n        assert [str(b.id), str(a.id)] == [str(row.id) for row in rows]"), "list") && assertsOrder(test("        rows = await repo.list()\n        assert (\n            ids(rows)\n            == [b.id, a.id]\n        )"), "list") && assertsOrder(test("        rows = await repo.list()\n        assert ids(rows) == \\\n            [b.id, a.id]"), "list"));
  check("A14: a position taken from the result carries the order into any assert on it", assertsOrder(test("        rows = await repo.list()\n        first = rows[0]\n        assert first.pinned is True"), "list") && assertsOrder(test("        first = (await repo.list())[0]\n        assert first.pinned is True"), "list") && assertsOrder(test("        rows = await repo.list()\n        first_code = rows[0].code\n        assert first_code == 'b'"), "list"));
  check("A15: a sorted copy compared with a literal is order-blind, a result compared with its sorted copy is not", !assertsOrder(test("        rows = await repo.list()\n        assert sorted(row.code for row in rows) == ['a', 'b']"), "list") && assertsOrder(test("        rows = await repo.list()\n        codes = [row.code for row in rows]\n        assert codes == sorted(codes, reverse=True)"), "list"));
  check("A16: the count unpacked beside the rows is no position, the rows still are", !assertsOrder(test("        rows, total = await repo.list()\n        assert total == 2\n        assert len(rows) == 2"), "list") && assertsOrder(test("        rows, total = await repo.list()\n        assert rows[0].code == 'b'"), "list") && assertsOrder(test("        rows, total = await repo.list()\n        assert [row.code for row in rows] == ['b', 'a']"), "list"));
  check("A17: a name rebound to a sorted call is no longer the unsorted result", !assertsOrder(test("        rows = await repo.list()\n        assert len(rows) == 2\n        rows = await repo.list(sort='code', order='desc')\n        assert rows[0].code == 'b'"), "list"));
  check("A18: sort=None names no sort; the sort keyword is the one the method hands to ordered()", assertsOrder(test("        rows = await repo.list(sort=None)\n        assert rows[0].code == 'b'"), "list") && !assertsOrder(test("        rows = await repo.list(sort_by='code')\n        assert rows[0].code == 'b'"), "list", "sort_by"));
  check("A19: any of the methods that reach the order may be the one called", assertsOrder(test("        rows = await repo.latest()\n        assert rows[0].code == 'b'"), ["recent", "latest"]) && !assertsOrder(test("        rows = await repo.other()\n        assert rows[0].code == 'b'"), ["recent", "latest"]));
  check("A20: a slice of the result is a position, its length is not", assertsOrder(test("        rows = await repo.list()\n        top = rows[:2]\n        assert {row.code for row in top} == {'b', 'd'}"), "list") && !assertsOrder(test("        rows = await repo.list()\n        top = rows[:2]\n        assert len(top) == 2"), "list"));
  check("A21: the length of the call compared with a literal is no order assertion", !assertsOrder(test("        assert len(await repo.list()) == 2\n        assert (1, 2) == pair"), "list"));
  check("A22: class-based tests and unbalanced text do not throw", assertsOrder("class TestThing:\n    async def test_order(self, factory):\n        rows = await repo.list()\n        assert rows[0].code == 'b'\n", "list") && assertsOrder("assert (((\nrows = [", "list") === false && ownOrders("ordered(((").length === 0);
  // r150 실측: 필터로 한 행만 남긴 호출의 `filtered[0]` 이 순서 단언으로 읽혀, 순서 테스트가 없는 셀 둘에서 검사가 침묵했다(보관 vehicle 40셀 중 28셀이 이 꼴을 갖고 있다). 한 행에는 순서가 없다.
  check("A24: a position on a result asserted to hold one row is no order assertion, whichever assert comes first", !assertsOrder(test("        filtered = await repo.list(code='a')\n        assert len(filtered) == 1\n        assert filtered[0].code == 'a'"), "list") && !assertsOrder(test("        filtered = await repo.list(code='a')\n        assert filtered[0].code == 'a'\n        assert 1 == len(filtered)"), "list") && !assertsOrder(test("        filtered = await repo.list(code='a')\n        assert len(filtered) == 1\n        only = filtered[0]\n        assert only.code == 'a'"), "list"));
  check("A25: the same name bound again to a longer result still asserts; a length other than one changes nothing", assertsOrder(test("        rows = await repo.list(code='a')\n        assert len(rows) == 1\n        assert rows[0].code == 'a'\n        rows = await repo.list()\n        assert len(rows) == 2\n        assert rows[0].code == 'b'"), "list") && assertsOrder(test("        rows = await repo.list()\n        assert rows[0].code == 'b'\n        rows = await repo.list(code='a')\n        assert len(rows) == 1"), "list") && assertsOrder(test("        rows = await repo.list()\n        assert len(rows) == 10\n        assert rows[0].code == 'b'"), "list"));
  check("A26: a one-row test beside a real order test in the same file leaves the file asserting", assertsOrder(test("        filtered = await repo.list(code='a')\n        assert len(filtered) == 1\n        assert filtered[0].code == 'a'") + test("        rows = await repo.list()\n        assert rows[0].code == 'b'"), "list"));
  // 독립 검토(한 행 제외의 델타): `list(offset=1, limit=1)` 의 한 행은 순서가 고른 행이라 가장 좁은 순서 단언인데 "한 행"으로 읽혀 거부됐다(보관 원장 셀 둘이 이 꼴). 창을 이름으로 준 호출은 한 행으로 읽지 않는다.
  check("A27: the one row of a window is the row the order chose - offset/limit keeps a one-row result an order assertion", assertsOrder(test("        page = await repo.list(offset=1, limit=1)\n        assert len(page) == 1\n        assert page[0].code == 'a'"), "list") && assertsOrder(test("        page = await repo.list(limit=1)\n        assert len(page) == 1\n        top = page[0]\n        assert top.code == 'b'"), "list") && !assertsOrder(test("        page = await repo.list(sort='code', limit=1)\n        assert len(page) == 1\n        assert page[0].code == 'a'"), "list"));
  // 같은 검토: 행을 먼저 꺼내고 그 뒤에 한 행임을 단언해도 한 행이다 — 꺼낸 이름은 끝에서 출처를 따라가 판정한다.
  check("A28: a row taken before the one-row assert is still that one row", !assertsOrder(test("        filtered = await repo.list(code='a')\n        only = filtered[0]\n        assert len(filtered) == 1\n        assert only.code == 'a'"), "list") && assertsOrder(test("        rows = await repo.list()\n        first = rows[0]\n        assert len(rows) == 2\n        assert first.code == 'b'"), "list"));
  // 같은 검토: `== 1` 뒤에 식이 이어지면 한 행이라는 단언이 아니다.
  check("A29: a length compared with a sum, or one arm of an `or`, does not say one row", assertsOrder(test("        rows = await repo.list()\n        assert len(rows) == 1 + len(seeded)\n        assert rows[0].code == 'b'"), "list") && assertsOrder(test("        rows = await repo.list()\n        assert len(rows) == 1 or rows\n        assert rows[0].code == 'b'"), "list") && assertsOrder(test("        rows = await repo.list()\n        assert n + 1 == len(rows)\n        assert rows[0].code == 'b'"), "list") && !assertsOrder(test("        rows = await repo.list(code='a')\n        assert len(rows) == 1, 'one match'\n        assert rows[0].code == 'a'"), "list"));
  // 재검토: 세 상태 추적으로 바꾸면서 `first, second = …` 뒤 행끼리의 비교를 놓쳤다 — 풀어 받은 이름을 행과 견주면 위치 단언이다. 수·상수와의 비교는 개수일 수 있어 아니다.
  check("A23: an unpacked name compared with a row is an order assertion; compared with a number or a constant it is not", assertsOrder(test("        first, second = await repo.list()\n        assert first == pinned_row"), "list") && assertsOrder(test("        first, second = await repo.list()\n        assert pinned_row is first"), "list") && !assertsOrder(test("        rows, total = await repo.list()\n        assert total == 2\n        assert total is not None\n        assert 2 == total"), "list") && !assertsOrder(test("        rows, total = await repo.list()\n        assert total == len(seeded)"), "list"));
}

{
  const root = mkdtempSync(join(tmpdir(), "own-order-"));
  const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  try {
    put("backend/app/models/thing.py", MODEL);
    put("backend/app/repositories/thing.py", repo(["Thing.pinned.asc()", "Thing.id"]));
    check("T1: with no test file yet, nothing is owed", ownOrderIssues(root).length === 0);
    put("backend/tests/repositories/test_thing.py", test("        rows = await repo.list()\n        assert len(rows) == 2"));
    const issues = ownOrderIssues(root);
    check("T2: a lead-choosing default with no order assertion is one finding at the call's line", issues.length === 1 && /^backend\/app\/repositories\/thing\.py:6: when the caller names no sort, `list` returns /.test(issues[0]) && issues[0].includes("(`Thing.pinned.asc()` - "));
    check("T3: the finding says which rows come first now and asks for two rows that differ in that column", /returns the rows where `pinned` is false before the rows where it is true/.test(issues[0] ?? "") && /seed two rows that differ in `pinned`/.test(issues[0] ?? "") && /the row the requirement puts first/.test(issues[0] ?? ""));
    // 실모델 스모크 1회차: "그 순서를 단언하라"만 읽은 모델이 쿼리에서 기대값을 베껴 뒤집힌 순서를 그대로 단언했다.
    // 그래서 문구는 단언보다 대조를 먼저 시킨다 — 요구 문장과 견주고, 반대면 쿼리를 고친다. 방향은 조건으로만 말한다.
    check("T3b: the comparison with the requirement comes before the test, and both outcomes are spelled out", /put it next to that sentence: if they agree, the query stays; if the requirement puts the other rows first, the term is reversed - make it `\.desc\(\)`\. Then, in tests\/repositories\/test_thing\.py/.test(issues[0] ?? ""));
    check("T3d: the finding shows the assertion shapes the check reads", (issues[0] ?? "").includes("`rows[0]`, or the whole result `== [first, second]`"));
    put("backend/app/repositories/thing.py", repo(["Thing.pinned.desc()", "Thing.id"]));
    check("T3c: the opposite default gets the mirrored finding - the check favours neither direction", /is true before the rows where it is false/.test(ownOrderIssues(root)[0] ?? "") && /if the requirement puts the other rows first, the term is reversed - drop the `desc`/.test(ownOrderIssues(root)[0] ?? ""));
    // 독립 검토: 뒤쪽 항의 선택은 앞 항이 같은 행들 사이에서만 참이다 — 문구가 그 조건을 말하고, 시드도 앞 항이 같아야 한다.
    put("backend/app/repositories/thing.py", repo(["Thing.code", "Thing.pinned"]));
    check("T3e: a later term is stated among rows that tie on the terms before it, and the seed ties on them", /no sort, among rows that tie on `Thing\.code`, `list` returns/.test(ownOrderIssues(root)[0] ?? "") && /seed two rows that tie on `Thing\.code` and differ in `pinned`/.test(ownOrderIssues(root)[0] ?? ""));
    put("backend/app/repositories/thing.py", repo(["case((Thing.code == 'a', 0), else_=1).desc()", "Thing.id"]));
    check("T3f: a computed term is described without a direction, and what changes is the expression", /`list` orders by `case\(.*\)\.desc\(\)`, an expression that decides which rows come first/.test(ownOrderIssues(root)[0] ?? "") && /the expression is what changes/.test(ownOrderIssues(root)[0] ?? "") && !/largest|lowest/.test(ownOrderIssues(root)[0] ?? ""));
    put("backend/app/repositories/thing.py", repo(["Thing.pinned.asc()", "Thing.id"]));
    put("backend/tests/repositories/test_thing_order.py", test("        rows = await repo.list()\n        assert rows[0].pinned is False"));
    check("T4: the assertion may live in a split test file of the same module", ownOrderIssues(root).length === 0);
    put("backend/tests/repositories/test_thing_order.py", test("        pass"));
    put("backend/app/repositories/thing.py", repo(["Thing.code", "Thing.id"]));
    check("T5: a default of plain ascending columns owes no order test", ownOrderIssues(root).length === 0);
    // 형제 모듈을 비추는 테스트 파일(test_thing_type.py ↔ thing_type.py)은 thing.py 의 분할 파일이 아니다.
    put("backend/app/repositories/thing.py", repo(["Thing.pinned.asc()", "Thing.id"]));
    put("backend/app/repositories/thing_type.py", "class ThingTypeRepository:\n    async def get(self, type_id):\n        return None\n");
    put("backend/tests/repositories/test_thing_type.py", test("        rows = await repo.list()\n        assert rows[0].pinned is False"));
    check("T6: a sibling module's test file does not answer for this module", ownOrderIssues(root).length === 1);
    put("backend/tests/repositories/test_thing.py", test("        rows = await repo.list()\n        assert [row.code for row in rows] == [b.code, a.code]"));
    check("T7: the assertion in the module's own file answers it", ownOrderIssues(root).length === 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

{
  // 기준선이 이 계약을 실제로 지나는지 — 선두를 고르는 기본 순서가 하나도 없으면 검사는 공허하게 초록이다.
  const { readFileSync } = await import("node:fs");
  const { layerFiles } = await import(pathToFileURL(`${REPO}/${SANDBOX_DIR}/.omp/hooks/lib/backend-layout.ts`).href);
  const app = `${REPO}/${SANDBOX_DIR}/backend/app`;
  const known = booleanColumns(layerFiles(`${app}/models`).map((file) => readFileSync(`${app}/models/${file}`, "utf-8")));
  const choosing = layerFiles(`${app}/repositories`).flatMap((file) => ownOrders(readFileSync(`${app}/repositories/${file}`, "utf-8"))).filter((order) => lead(order.terms, known));
  check("B1: the baseline has a list whose own order chooses a lead", choosing.length >= 1);
  check("B2: and every such list is asserted, so the baseline is green on its own tests", ownOrderIssues(`${REPO}/${SANDBOX_DIR}`).length === 0);
}

console.log(failures ? `\n${failures} FAILED` : "\nall green");
process.exit(failures ? 1 : 0);

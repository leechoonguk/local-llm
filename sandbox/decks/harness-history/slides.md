---
marp: true
theme: einstein
paginate: true
header: "하네스 실측 & 판단 이력"
footer: "FastAPI Standard — Harness History"
style: |
  section {
    font-size: 22px;
  }
  h1 {
    font-size: 1.6em;
    margin-top: 0.1em;
    margin-bottom: 0.3em;
  }
  h2 {
    font-size: 1.25em;
  }
  table {
    font-size: 0.68em;
  }
  th, td {
    padding: 0.22em 0.5em;
  }
  .lead {
    text-align: center;
    font-size: 1.3em;
    font-weight: bold;
    margin-top: 1.2em;
  }
  .muted {
    font-size: 0.85em;
  }
  code {
    font-size: 0.85em;
  }
---
<!-- sync: backend-agent-contract.md=b3f36a5cc5ff9985 -->
<!-- sync: backend-agent.md=9a44fa2269d3e702 -->
<!-- sync: backend-api-http.md=0e86732880f9c709 -->
<!-- sync: backend-api-keys.md=240f10d0c15e7197 -->
<!-- sync: backend-app-forbidden-tokens.md=8b80f9d9fabee937 -->
<!-- sync: backend-app-setup.md=17d665e697444fd2 -->
<!-- sync: backend-audit-log.md=8ff51ab42272c7b2 -->
<!-- sync: backend-auth.md=96c341a1d5492ff5 -->
<!-- sync: backend-background-tasks.md=f44f5777655cd583 -->
<!-- sync: backend-batch.md=227c7444ab352b74 -->
<!-- sync: backend-code-conventions.md=0bf48fdb99b9c4f1 -->
<!-- sync: backend-contract.md=9972041ca942f822 -->
<!-- sync: backend-core-config.md=2df96e9e761e6fea -->
<!-- sync: backend-domain.md=791119cb639c6d25 -->
<!-- sync: backend-exceptions.md=7af23ee91247b2e3 -->
<!-- sync: backend-file-upload.md=417dc0174bf98a36 -->
<!-- sync: backend-identity-tokens.md=e3d64c5cb15a48f5 -->
<!-- sync: backend-integration-configuration.md=7b257f91b4deb9ee -->
<!-- sync: backend-integration.md=44f89e3261744814 -->
<!-- sync: backend-ledger.md=ded8611c6ef73c39 -->
<!-- sync: backend-makefile.md=9cde06e753e04292 -->
<!-- sync: backend-middleware.md=fcadfdcdcc9ae677 -->
<!-- sync: backend-migrations.md=5bdf998cc496742f -->
<!-- sync: backend-model-files.md=b2c5f76dc38e3ed2 -->
<!-- sync: backend-naming.md=03330c0adc5c321f -->
<!-- sync: backend-ownership.md=9ca5c8030acd972c -->
<!-- sync: backend-rate-limit.md=5770db3d71475d11 -->
<!-- sync: backend-redis-cache.md=86ce5ccbbe5436f0 -->
<!-- sync: backend-relations.md=17b698a71174768d -->
<!-- sync: backend-repository-files.md=fa3f896ca53da72f -->
<!-- sync: backend-router-params.md=dab8beda7da3d672 -->
<!-- sync: backend-router-wiring-tokens.md=3cc0419cfed317b6 -->
<!-- sync: backend-service-boundary-tokens.md=b2fba2160ead87a3 -->
<!-- sync: backend-service-injection.md=97e365c376f7b69d -->
<!-- sync: backend-sse.md=69de863a0eaf5e50 -->
<!-- sync: backend-table-design.md=1ca63d5df32f0e16 -->
<!-- sync: backend-testing.md=e02bb8082aa73c02 -->
<!-- sync: backend-transaction.md=cfbff00e8b6c5268 -->
<!-- sync: code-layout.md=8c1eaf01a499e622 -->
<!-- sync: decks-sync.md=e003ffe7cce93087 -->
<!-- sync: duplicate-blocks.md=8a290f55aa993b55 -->
<!-- sync: environment.md=f48ad596abcecab8 -->
<!-- sync: frontend-agent-ui.md=183d424835775511 -->
<!-- sync: frontend-api-layer.md=a3ae70a98ad25ee7 -->
<!-- sync: frontend-code-conventions.md=6b4773fce1f1884c -->
<!-- sync: frontend-components.md=7ee4b218f49d81b6 -->
<!-- sync: frontend-contract.md=74f0f84284b88599 -->
<!-- sync: frontend-design.md=0b4ee34f145fb1a5 -->
<!-- sync: frontend-domain.md=1e6ff65bc14c663e -->
<!-- sync: frontend-i18n.md=8f29e0573d1d25b6 -->
<!-- sync: frontend-makefile.md=6a0609bd679b7c7c -->
<!-- sync: frontend-routing.md=7a4605df9f4fb4c0 -->
<!-- sync: frontend-screens.md=fa1107ff72dc13c2 -->
<!-- sync: omp-ast-rules.md=0c012436afb7797a -->
<!-- sync: omp-conventions.md=0c936acee9cc3d05 -->
<!-- sync: omp-hook-crash-guard.md=a738e96b64572770 -->
<!-- sync: omp-hooks.md=32e20da49c418c56 -->
<!-- sync: omp-naming-consistency.md=0517ece90d59ff30 -->
<!-- sync: omp-skills.md=565606e45030ad9c -->
<!-- sync: product-areas.md=daf6251211cf9e2a -->
<!-- sync: root-git-workflow.md=f0426b4545558ce8 -->
<!-- sync: root-makefile.md=c572dfa2d9086d41 -->
<!-- sync: tooling.md=00ce26b50ca28f75 -->
<!-- sync: strict-additive-writes.ts=8322ad6d204bcba2 -->
<!-- sync: strict-backend-app-structure.ts=d149a165fe4cb13e -->
<!-- sync: strict-backend-migrations.ts=6667b22deaf65a7d -->
<!-- sync: strict-command-routing.ts=0046e82aff08379b -->
<!-- sync: strict-frontend-app-structure.ts=ff3bfbaaae973a76 -->
<!-- sync: strict-no-subagents.ts=442ea25cec44fa09 -->
<!-- sync: strict-no-vcs-publish.ts=f47a0e90c7aad06b -->
<!-- sync: strict-rule-sections.ts=b9cc66188ae7bff7 -->
<!-- sync: strict-tooling.ts=f7d4539448fee996 -->
<!-- sync: check-ast-rules.ts=02939fa97e028c08 -->
<!-- sync: check-backend-agent-contract.ts=359ae4216bed3fc2 -->
<!-- sync: check-backend-agent.ts=2b91a739d34eee7e -->
<!-- sync: check-backend-api-http.ts=bc6f4dd1dc00b1ae -->
<!-- sync: check-backend-api-keys.ts=354c757e938e3642 -->
<!-- sync: check-backend-app-setup.ts=521ec2a82950bf47 -->
<!-- sync: check-backend-audit-log.ts=556ba3b7e59fb9a4 -->
<!-- sync: check-backend-auth.ts=36aa2f114b7893e5 -->
<!-- sync: check-backend-background-tasks.ts=ce650499e3873dae -->
<!-- sync: check-backend-batch.ts=e04a6903ce43d5f1 -->
<!-- sync: check-backend-contract.ts=a0462a878c8e5007 -->
<!-- sync: check-backend-core-config.ts=80bf2b91f94b74c4 -->
<!-- sync: check-backend-domain.ts=81e8cc0d4a49b681 -->
<!-- sync: check-backend-exceptions.ts=9b37d19d23d22b32 -->
<!-- sync: check-backend-file-upload.ts=b24433ded49eb052 -->
<!-- sync: check-backend-integration-configuration.ts=4b408258d26c231e -->
<!-- sync: check-backend-integration.ts=ced6b4ddedab32af -->
<!-- sync: check-backend-ledger.ts=4268264dfbf18a37 -->
<!-- sync: check-backend-middleware.ts=cf8567c4fcca47f3 -->
<!-- sync: check-backend-migrations.ts=a228e46a3c5fe1f5 -->
<!-- sync: check-backend-model-files.ts=db139dedd0648874 -->
<!-- sync: check-backend-naming.ts=1d90130ea78e6da8 -->
<!-- sync: check-backend-ownership.ts=fac9867cc93b8452 -->
<!-- sync: check-backend-rate-limit.ts=090e56461e91a388 -->
<!-- sync: check-backend-redis-cache.ts=e6d84753c9616e41 -->
<!-- sync: check-backend-relations.ts=5839cc44e1cd71cb -->
<!-- sync: check-backend-repository-files.ts=1e0f1787cf35cc59 -->
<!-- sync: check-backend-router-params.ts=80554427f08df829 -->
<!-- sync: check-backend-service-injection.ts=3ab6ab63323b8bf6 -->
<!-- sync: check-backend-sse.ts=f3cc51a43e2638dd -->
<!-- sync: check-backend-table-design.ts=c778573e0f6ebfc3 -->
<!-- sync: check-backend-tests.ts=295de7ee70d8ef3e -->
<!-- sync: check-backend-transaction.ts=004361472f04a586 -->
<!-- sync: check-code-layout.ts=2e54c6de0a73f5a7 -->
<!-- sync: check-decks-sync.ts=4d36a61e7de72654 -->
<!-- sync: check-duplicate-blocks.ts=4c03b54946771f2b -->
<!-- sync: check-environment.ts=e5be35a0c4df4958 -->
<!-- sync: check-frontend-agent-ui.ts=61b5a60bf0e61fdd -->
<!-- sync: check-frontend-api-layer.ts=96222f7e6d362caa -->
<!-- sync: check-frontend-code.ts=1bc3d307fdaef446 -->
<!-- sync: check-frontend-components.ts=3785d33d702d0e62 -->
<!-- sync: check-frontend-contract.ts=b712a0f341f21df7 -->
<!-- sync: check-frontend-design.ts=cb84af61b54c16f5 -->
<!-- sync: check-frontend-domain.ts=3e9989994bf92a42 -->
<!-- sync: check-frontend-i18n.ts=ef33f6a408b05aba -->
<!-- sync: check-frontend-routing.ts=d27e9151b96d72b6 -->
<!-- sync: check-frontend-screens.ts=8977b1536b4828e9 -->
<!-- sync: check-frontend-types.ts=4a30f271332c6c27 -->
<!-- sync: check-makefiles.ts=30bc1f153b716e01 -->
<!-- sync: check-omp-hooks.ts=1db35cba05aaa853 -->
<!-- sync: check-omp-rules.ts=533d266ffacafa98 -->
<!-- sync: check-omp-skills.ts=86069fd4693d7065 -->
<!-- sync: check-omp-types.ts=38ca205797d33401 -->
<!-- sync: check-product-areas.ts=84de7c6248bf15e9 -->
<!-- sync: check-tooling.ts=fa632e80d3eb1657 -->
<!-- sync: check-verify.ts=fc7e54350d202e60 -->
<!-- sync: lib/ast-rules.ts=7d8313da1927a4d5 -->
<!-- sync: lib/backend-agent-contract.ts=7464ece9b6921fae -->
<!-- sync: lib/backend-agent-trace.ts=79823bf6a7eeb24c -->
<!-- sync: lib/backend-agent.ts=feb13e56eb590174 -->
<!-- sync: lib/backend-api-flow.ts=a46af7c94155916f -->
<!-- sync: lib/backend-api-http.ts=736f05969562fec0 -->
<!-- sync: lib/backend-auth.ts=37171f1e127f8dfb -->
<!-- sync: lib/backend-closed-vocab.ts=d51f7d4da416232b -->
<!-- sync: lib/backend-derivations.ts=1bd767e5d98e1526 -->
<!-- sync: lib/backend-domain-layers.ts=c966d9426fed0a28 -->
<!-- sync: lib/backend-domain-structure.ts=7f95a0f5c74229b7 -->
<!-- sync: lib/backend-exceptions.ts=1b33fee64b67b5d9 -->
<!-- sync: lib/backend-external-api-probe.ts=455eec117779f7ea -->
<!-- sync: lib/backend-integration-configuration.ts=cd20bbb8991be903 -->
<!-- sync: lib/backend-layout.ts=f153774cf358e1af -->
<!-- sync: lib/backend-ledger-feeds.ts=bd01d6cb84d7eca5 -->
<!-- sync: lib/backend-migration-policy.ts=8414cb5212308c7e -->
<!-- sync: lib/backend-model-files.ts=850424f4ca8939b5 -->
<!-- sync: lib/backend-naming.ts=9985e261135d4cb1 -->
<!-- sync: lib/backend-orm-sync.ts=5413d3f4944c9192 -->
<!-- sync: lib/backend-own-order.ts=79497d6de11f2af9 -->
<!-- sync: lib/backend-reachability.ts=a38e500bb7b349ef -->
<!-- sync: lib/backend-relations.ts=d3039d56b241ab22 -->
<!-- sync: lib/backend-repository-files.ts=3b8f01867ced3273 -->
<!-- sync: lib/backend-service-injection.ts=ebfc6cbfc833b8cb -->
<!-- sync: lib/backend-test-packages.ts=fe9e67825d44b67e -->
<!-- sync: lib/frontend-agent-ui.ts=fbd594364e6693d6 -->
<!-- sync: lib/frontend-component-split.ts=1dd21be763173f9c -->
<!-- sync: lib/frontend-contract.ts=692857a317f71071 -->
<!-- sync: lib/frontend-grid-width.ts=643e5977ebbc6568 -->
<!-- sync: lib/frontend-i18n.ts=6d311e5592da6d1f -->
<!-- sync: lib/frontend-record-dialog.ts=66528fadd2e4b4fa -->
<!-- sync: lib/frontend-request-contract.ts=2686edaea1005aa5 -->
<!-- sync: lib/frontend-routes.ts=a00b990734d57163 -->
<!-- sync: lib/frontend-screen-probe.ts=7812dffbc3e11bb0 -->
<!-- sync: lib/frontend-source.ts=15398f35008f4fd9 -->
<!-- sync: lib/frontend-types.ts=56f8a667b6297239 -->
<!-- sync: lib/frontend-usage.ts=62098e60e5036095 -->
<!-- sync: lib/harness-env.d.ts=c41ee1561d50960b -->
<!-- sync: lib/hook-changed-checks.ts=90363a446ea24559 -->
<!-- sync: lib/hook-domain-literals.ts=545510c2842e7c13 -->
<!-- sync: lib/hook-dormancy.ts=764526765b1aba69 -->
<!-- sync: lib/hook-duplicate-blocks.ts=c105ddc5ed3699b3 -->
<!-- sync: lib/hook-metrics.ts=0e383f687f1c56da -->
<!-- sync: lib/hook-mutating-tools.ts=55386356bae189c9 -->
<!-- sync: lib/hook-postgres.ts=ee4a36f6831e2144 -->
<!-- sync: lib/hook-product-areas.ts=539e39ef0937e118 -->
<!-- sync: lib/hook-project-root.ts=0e1d4435572d149c -->
<!-- sync: lib/hook-rule-hint.ts=a9e6b3b9f9262179 -->
<!-- sync: lib/hook-safety-guard.ts=6d23050389a76a12 -->
<!-- sync: lib/hook-scope.ts=7bdf79caa1d5a523 -->
<!-- sync: lib/hook-tool-paths.ts=0517b61f2aa28b28 -->
<!-- sync: lib/hook-visibility.ts=dffd8d84a0e8be29 -->
<!-- sync: ast-grep/rules/audit/=fa43ff9131409a46 -->
<!-- sync: ast-grep/rules/audit-readonly/=4371bf3c9670540a -->
<!-- sync: ast-grep/rules/auth/=ef53c5cd221f6c11 -->
<!-- sync: ast-grep/rules/background/=2631432e24043280 -->
<!-- sync: ast-grep/rules/batch/=83315096b3e5ef98 -->
<!-- sync: ast-grep/rules/cache/=0c4f126bc1ea5cd5 -->
<!-- sync: ast-grep/rules/conventions/=f9af2070ed6ab3d6 -->
<!-- sync: ast-grep/rules/domain/=ccec8670ed0fef6e -->
<!-- sync: ast-grep/rules/env-security/=b3302595d17d11db -->
<!-- sync: ast-grep/rules/environment/=fb6e9a8e5845def9 -->
<!-- sync: ast-grep/rules/exceptions/=96aa346a8794b720 -->
<!-- sync: ast-grep/rules/factory/=f12bdc8bde61c55a -->
<!-- sync: ast-grep/rules/frontend-api/=c7b82385c1a92ade -->
<!-- sync: ast-grep/rules/frontend-screen/=1c0b4de411947650 -->
<!-- sync: ast-grep/rules/integration/=90b1990249a39920 -->
<!-- sync: ast-grep/rules/layering/=0cd53dee4be2a527 -->
<!-- sync: ast-grep/rules/logging/=e8a48abc7061fc3c -->
<!-- sync: ast-grep/rules/model/=3096d5b4eb5b20a8 -->
<!-- sync: ast-grep/rules/naming/=20d21ed70309940d -->
<!-- sync: ast-grep/rules/offload/=4bb3cc65a9370b86 -->
<!-- sync: ast-grep/rules/ownership/=9723397c4a35ebf5 -->
<!-- sync: ast-grep/rules/ownership-router/=cf764d3af48ee904 -->
<!-- sync: ast-grep/rules/router/=d3cbca387319589b -->
<!-- sync: ast-grep/rules/service/=45cc71c05ceb3001 -->
<!-- sync: ast-grep/rules/sse/=4783690ba4800aa2 -->
<!-- sync: ast-grep/rules/transaction/=c613686939e1ac96 -->
<!-- sync: ast-grep/rules/transaction-manual/=9c18c2f542533230 -->
<!-- sync: ast-grep/rules/upload/=db8cc2d3547eabc2 -->
<!-- sync: extensions/checkpoint/=c851e96f9acdc1ea -->
<!-- sync: extensions/continuity/=37e8344a16bdbf00 -->
<!-- sync: extensions/early-checks/=4d7c5b06c3fb79df -->
<!-- sync: extensions/edit-headers/=82fa5e968e701c70 -->
<!-- sync: extensions/repeat-guard/=34dc1386e70e8678 -->

# 하네스 실측 & 판단 이력

<p class="lead">규칙·훅·확장이 지금의 모양이 된 이유 — 날짜 붙은 사건 기록</p>

<p class="muted">규칙 파일은 불변식만 말한다(omp-conventions: "a rule carrying every
past number stops reading as a contract"). 그 불변식을 만든 사건과 수치는
여기에 남는다. 도메인 데이터의 실측은 코드 옆 날짜 붙은 docstring 한 줄에,
이 덱은 하네스 자신의 이력이다.</p>

---

## §1 규칙·TTSR 작성 규약이 생긴 사건

| 날짜 | 사건 | 남은 규약 |
|---|---|---|
| 2026-08-31 | `condition` 을 명령 모양으로 좁히면서 `tool:write(...versions/*.py)` 스트림을 더한 편집 — 그 스트림에서 정규식이 절대 못 맞는데 모든 frontmatter 검사 통과 | 스코프 스트림마다 `fires-on` liveness 샘플 |
| 2026-08-31 | `pi.on("tool_result"` 는 발화, 직렬화형 `pi.on(\"tool_result\"` 는 무발화 — 인용부호 앞 `\\?` 로 해결 | 따옴표 포함 condition 은 JSON 이스케이프 내성 |
| 2026-08-31 | omp 가 YAML 리스트 scope 도 받는 것 확인(ttsr test 발화) — 하지만 파서·사람이 한 형태만 읽도록 문자열 한 줄로 표준화 | scope 는 문자열 한 줄 |
| 2026-09-01 | 풀스택 notice 셀: 60분 캡 타임아웃(검사 1개 남김) → 도메인 규칙을 순서+검증 구조로 바꾸자 65.5분 자체 종료 초록, 늦은-빨강 3계급 재현 0 | How-to 절은 ordered-verified 구조 |
| 2026-09-01 | `tool:edit(G)` 만 적힌 스코프는 편집 툴 구성이 바뀌는 순간 죽은 규칙 | 같은 글롭의 편집 툴 전부를 스코프에 적는다 |
| 2026-09-18 | 편집 도구 2팔 A/B(소형 TS 1개 + 이 저장소 실파일 535·310줄): 내장 `edit`(hashline) 대 외부 앵커 편집 플러그인 — 검증 12/12 동률, 결과 파일 사실상 동일, 내장 도구 오류 0 대 플러그인 1 | 편집은 내장 `edit`/`write` 만; 스코프도 그 둘만 적는다 |

---

## §2 훅 경제학 — 스코프·소유권·스로틀

| 날짜 | 실측 | 남은 규약 |
|---|---|---|
| 2026-08-29 (sandbox) | 변이 도구 결과 1회에 post 훅 36개가 write 6.8초 / bash 4.9초; 그중 3.3초는 `backend/` 편집과 무관한 하네스 메타 검사(2.7s check-omp-hooks, 0.4s check-omp-types) | 모든 post 훅은 경로 스코프 또는 `hook-scope: global — <reason>` |
| 2026-08-29 | 프롬프트 단위 프로브: 세션 벽시계의 22~36%가 도구 구간 | 비용 단위는 컨텍스트가 아니라 벽시계 |
| 2026-08-29 | 스로틀 A/B(`bench/…throttle.md`): 30초로 되돌린 셀쌍이 integration/rest 모두 TIMEOUT — 스로틀은 게이트의 지렛대가 아니다 | `FAILURE_THROTTLE_MS = 90s` 고정 |
| 2026-09-01 | post 훅 48곳이 각자 든 변이 도구 목록이 편집 툴 구성 변경에서 전부 우회됨 | `hook-mutating-tools.ts` 한 곳 소유 |
| 2026-09-01 | projectRoot 파생식 35개 복제, 순회 제외 목록 2곳 불일치 | `hook-project-root.ts` 한 곳 소유 |

---

## §3 additive-writes 가드 — 회귀와 오차단의 역사

| 날짜 | 사건 | 남은 판정 |
|---|---|---|
| 2026-08-28 | `services.py` User→Notice 통째 교체(7번째 관측), `include_router` 형제치환 회귀 1건 — 식별자 2개 규칙에 안 걸림 | 줄 모양 기반 등록-소실 판정 |
| 2026-08-28 | `+` 접두 없는 패치(`PUT 233:`)로 등록 줄 교체 — 파서 전체 무시, 회귀 1건; `CUT` 문법 부재 | 접두 선택화·삭제형 문법 추가 |
| 2026-08-28 | 훅 예외 → EISDIR 크래시 13/13, 한 셀의 edit 전멸(~10분) | 훅은 절대 던지지 않는다(fail-open) |
| 2026-08-28 | REG-WATCH 세션 상한이 앞선 파일에서 소진돼 main.py 소실 때 침묵 | 상한을 파일별로 변경 |
| 2026-08-30 | 전수 점검: 편집 2,923건 중 2,230건 `path` 없음·440건 태그 부착 — 가드 91% 무동작 | 경로 3원 판독(`path`/태그/`[rel#TAG]`) |
| 2026-08-30 | 자기 테스트 import 고치다 2회 연속 차단; 배선 줄에 이름 더하기 차단으로 라우터 등록 미완 | 테스트 경로 예외·항목 생존 기준 재정립 |

---

## §4 명령 라우팅·중복 블록

| 날짜 | 사건 | 남은 규약 |
|---|---|---|
| 2026-08-28 | ruff 자동수정이 alembic 37개 리비전을 +2256/-2413 순수 포맷 처닝 | alembic 은 포맷터 금지 |
| 2026-08-28 | `python` not found → 0.5분 우회 경로 실측 | `.venv` 절대경로 즉시 안내 |
| 2026-08-30 | eval 본문 우회 85건/25세션 (`subprocess.run(["pytest"…])`) | eval 본문도 라우팅 검사 |
| 2026-08-30 | `.py` 차단 9건 중 6건이 `backend/backend/...` 중복 경로 오타 | 오타를 먼저 짚는 안내 |
| 2026-09-01 | notice 셀: stale 전체 재작성 + 부분 편집 → 섹션 두 벌; 순번 캐스케이드가 "번호를 고쳐라"로 오도, 15분+ 재번호 루프 | `check-duplicate-blocks` 즉시 알림 (WINDOW=24, 정상 최대 반복은 마이그레이션 대칭 17줄 — 전수 스캔) |
| 2026-10-23 | agent-tool 셀: bash 62회 중 59회를 `make check-changed \| tail`·`make lint \| tail` 로 절단 — 마감 게이트가 초록 실행을 못 본 채 8번 막고 모델은 같은 `\| tail` 을 되풀이(~21턴), 캡에서 풀림. 전수 게이트(`make verify\|test`)만 막던 절단 가드의 틈 | `strict-command-routing` 이 검증 명령 전부(lint·typecheck·check-*·test-fast·pytest·vitest)의 절단을 거부, 마감 차단 메시지가 "잘린 실행은 세지 않는다"를 말한다 |
| 2026-10-23 | probe 셀(개정 하네스): 저장소 raise 금지가 들어가자 모델이 예외를 서비스로 올리지 않고 없앴다 — `delete` 가 아무것도 안 돌려주고 서비스도 안 보니 잡의 `except NotFoundError` 분기가 닿지 않는 코드가 됐다(테스트는 몽키패치로만) | 규칙 10 의 후반부 `service-decides-not-found.yml` — id 를 받는 서비스 `get`/`delete` 는 `NotFoundError` 를 던진다 |
| 2026-10-23 | agent-tool 셀(개정 하네스): 바뀐 pytest 초록 + `check-changed` 초록으로 마감했는데 루트 게이트가 lint 12건으로 빨강 — 세션에서 `make lint` 0회 | `check-changed` 가 바뀐 서브트리의 lint·typecheck 까지 돈다 |

---

## §5 continuity 확장 — 세션 규율의 실험 기록

| 날짜 | 실측 | 남은 설계 |
|---|---|---|
| 2026-08-27 | zero-base 재설계; gatefix-a2 에서 4개 시그니처 전진 중 컷 오발화; 성공 셀에서 stale red 가 END-GATE 2발 소진 | 시그니처 교체 시 시계 연장·full-gate 성공은 무조건 clear |
| 2026-08-28 | 널 블록에서 풀 게이트 무실행 종료·backend 초록 + 경고 위 종료가 finish-check ×2 통과(부검) | 하드 finish-block |
| 2026-08-29 | 하위 게이트 11회·루트 0회를 초록으로 셈 — 최종 루트 게이트 exit 2 | SUBDIR_GATE 는 풀 게이트 불인정 |
| 2026-08-29 | 인터랙티브: 프롬프트마다 상태 초기화 — p2·p3 게이트 15회 뒤 p4 가 재차단 | `.omp/state/discipline.json` 영속화 |
| 2026-08-30 | 정체 세션: ctx 96,074·턴 183초에도 성장예산 컷 무발화; rest 6셀 짝 비교에서 컷 팔 0/3, 무컷 팔 1/3 | 질병 컷 제거, 절대 상한만 env 토글 |
| 2026-09-02 | 퇴행 루프에 무제한 게이트: 차단 104회 × ~25s, 차단 프롬프트가 ctx 91k → 창 초과 종료 | `FINISH_BLOCK_MAX = 8`, 이후 빨간 종료가 곧 측정 |
| 2026-09-17 | 비례 규칙(작은 변경 = 타깃 검증 마감) 철회 — post 훅 자동 실행을 끈 뒤(`disabledExtensions`, 변이 1건당 3.8s·세션 ~570s) 전제가 사라짐 | 마감 조건은 루트 `make verify` 하나 |
| 2026-10-22 | 작업 하나에 전수 게이트(회당 수 분)가 서너 번 돌았다 | 마감은 변경을 덮는 단위 검증, 전수 `make verify` 는 넘긴 뒤 1회 |
| 2026-10-23 | 단위 검증 정책의 첫 셀: 피험자가 check 7개를 골라 돌리고 `check-backend-tests` 를 빠뜨려 새 엔티티 라우트 3개가 API 테스트 없이 넘어감(n=2 동일) — post 훅은 꺼져 있고 커밋 게이트가 없어 루트 전용 검사는 작업 중 신호 0 | `make check-changed` — 훅이 선언한 범위가 바뀐 파일을 덮는 검사만 돈다(`check-verify` 제외), 마감 메시지가 가리킨다 |

---

## §6 백엔드 검사가 생긴 사건 (마이그레이션·관계)

| 날짜 | 사건 | 남은 검사 |
|---|---|---|
| 2026-09-08 | `common_standard_type_code` 가 15,806/57,457행에서 대상 없음; 원장 모델 위 relationship 14개 전수 무사용 | FK 금지·원장은 엣지의 끝점 금지 |
| 2026-09-08 | `foreign()` 을 로컬에 둔 list 엣지가 many-to-one 으로 객체 1개 반환(침묵) | `uselist=True` 요구 |
| 2026-09-09 | 손 실행 인덱스: 단일 컬럼 인덱스가 34,109 lossy blocks·1.2s/페이지 — 수정은 revision 158 (`__table_args__`) | DDL은 리비전으로만 |
| 2026-09-15 | `batch:<code>` 51~57자 vs `String(50)` — 첫 콜 로그에서 3개 잡 전사(19:04 KST) | 잡 코드 폭 비교 + 믹스인 리비전(268) |
| 2026-09-15 | `SKIPPED` 추가에 리비전 0건, 전 게이트 초록 — 첫 SKIPPED 런이 DB에 거부돼 derive 2건 영구 RUNNING | CHECK 어휘 리비전 요구 |
| 2026-09-15 | 리비전 66·70·72가 같은 파일명 — 계보 오독으로 검사 대상 2개 소실 | 시드 파일명 = 행의 정체 |
| 2026-09-16 | 리비전 248-250 `version` NOT NULL 무기본값 — 321윈도우 316,747레코드 완주 후 INSERT 사망(07:27 KST) | `compare_server_default` 상시 on |
| 2026-09-06/09-13 | 리비전 136-146 pkey 미개명 → `<old_table>_pkey1`; 게이트 전부 초록 | rename 은 pkey 동반 |

---

## §7 백엔드 검사가 생긴 사건 (원장·통합)

| 날짜 | 사건 | 남은 검사 |
|---|---|---|
| 2026-09-06 | rev 64에 시드된 2개 오퍼레이션을 5-잡 설계 내내 아무 잡도 안 읽음 — 원장은 rev 112/113 (3,393·9,633행, 2.3s·4.9s) | 페이징 오퍼레이션 ⇔ Feed 양방향 |
| 2026-09-08 | 한 피드 전수: 569,537레코드 중 1,627 반복, 419건 목록 컬럼 상이 — 최고(最古)는 빈 껍데기 | `newest="source_updated_at"` |
| 2026-09-13 | 같은 1.09M 행: 스크린 109콜 48.5분·API 2,176콜 66분·상세 스크린 25일 | 같은 모집단 원장은 API로만 |
| 2026-09-14 | 라벨 패밀리: 파생 6개가 1,055,682행 원장을 각자 스캔·파싱(6회) → 패밀리 재구축으로 2스캔 1파싱 | `rebuild_<name>_family` |
| 2026-09-15 | page_size 시드 누락 11건: 바코드 피드 259,680레코드가 2,462윈도우·7.5시간(정상 247), 지연 1.1→12s, 3키 1시간 잠금 — 수정은 rev 269 | 시드는 `page_size` 명시 |
| 2026-09-15 | 스플리터 2개: `()`만 세는 쪽이 `{}` 항목을 4조각(맨숫자 746·단위 367·잔여괄호 948) | 스플리터는 `split_list` 하나 |
| 2026-09-15 | 정규화 후보 3건 측정: `(고시형)` 123,215/663,361 — 제거 시 해석률 98.41→93.84% | 정규화 규칙은 수치로 채택 |

---

## §8 프론트 검사가 생긴 사건

| 날짜 | 사건 | 남은 검사 |
|---|---|---|
| 2026-09-09 | 814 분류·85 상태 — 평 드롭다운 사냥; 한 글자 검색 → 57,677 = SQL 카운트, 클리어로 1,640,212 복원 | facets + Autocomplete + equals |
| 2026-09-09 | rowKey 를 값으로 지음 → 충돌 키가 페이지마다 stale 행(10행 페이지에 19행) | `rowKey` 는 `.id` |
| 2026-09-09 | permanent 280px nav: 폰 콘텐츠 78px; 상태 메뉴 804px 전개 | 반응형 셸·`SELECT_MENU_MAX_HEIGHT` |
| 2026-09-09 | 기준규격 표가 174행 전부 `…` 클립 | 문장 값은 표가 아니라 아웃라인 |
| 2026-09-10 | SSE 버블 14→20→44→55자/200ms 프레임 — 토큰 착지 검증 | 스트림 검증 표준 |
| 2026-09-13 | 표시사항 탭 카드 0px vs 기준규격 16px | `SECTION_GAP` 스택 요구 |
| 2026-09-15 | 946 사건 / 1.9M 제품 — 컬럼은 99.95% 0 | 소유자 컬럼 대신 독립 리스트 |
| 2026-09-16 | "신고 0 · 사건 0" 카드(227/1,978,865); 긴 분류 라벨 124px 필요/90px 배정; 캔버스 잉크 측정(600 14px·700 12px) | `> 0` 가드·컬럼 폭 검사 |
| 2026-09-16 | 리스트 훅 재사용 룩업: 행 클릭이 직전 제품 다이얼로그(886px 남의 회사) | 룩업은 전용 훅 |

---

## §9 통합·스킬 실측

| 날짜 | 사건 | 남은 절차 |
|---|---|---|
| 2026-09-05 | 한 검색 오퍼레이션 501+ → HTTP 200 빈 리스트(피드 끝과 동형); 한 피드 구간별 컬럼 충전율 함정 | 천장 이분탐색·플로어 가드 |
| 2026-09-06 | 두 포털 무로그인 측정 절차 확립; downgrade 로 1,072,054행·7시간 증발 | 원장 create 아래로 downgrade 금지 |
| 2026-09-07 | 첫 크론 밤: 2,258윈도우·3키 6h05m — 첫 실행이 윈도우 1에서 1시간 대기(정상) | 쿼터는 대기 |
| 2026-09-13 | 스크린 포털: 2콜/s 응답·3콜/s 에 호스트 전체 ~15분 차단(38콜 후); httpx 는 모바일 마크업(15,216B `mo-td`)·Chrome 은 데스크톱(12,865B `pc-td`); 폼 필드 3개 추가 시 거부 | `min_interval_ms`·UA LITERAL·폼 정확 집합 |
| 2026-09-13 | `.py` 프로브를 `app/` 옆에 저장 → dev reload 가 109윈도우 중 7에서 패스 중단 | 라이브 패스 중 `backend/` 쓰기 금지 |

## §10 컨텍스트·히스토리 읽기

| 날짜 | 사건 | 남은 절차 |
|---|---|---|
| 2026-10-25 | 셀 첫 3분에 컨텍스트 21k → 73k — 읽기가 툴 출력의 83%, 1197줄 규칙 문서를 과제가 두세 절만 가리켰는데도 통째로 읽음. RULES.md 문단만으로는 첫 읽기가 안 바뀜 | `strict-rule-sections` — 긴 규칙 문서는 목차를 돌려주고 범위 읽기만 통과 |
| 2026-10-25 | 셀에서 `git show HEAD:…` 를 막은 사유가 은퇴한 reproduce 모양 문구였고 대안이 없어, 같은 호출을 3초 간격 12회 넘게 되풀이하다 오류 턴으로 세션 종료(빨강) | 셀에서 `git diff`·`git show HEAD:<경로>` 개방, 사유가 열린 모양을 가리킴 |
| 2026-10-26 | 셀 시간 분해(7셀·1,944턴 회귀): 툴 실행 2~5%, 턴당 고정비 21%, 새 입력 재프리필 36%, 평균 75~81k 컨텍스트로 느려진 디코드 39%. shake 는 평균 컨텍스트를 못 낮춤 | `checkpoint` 확장 — todo 경계의 인계 메모를 다음 압축의 요약으로 |
| 2026-10-27 | 10셀 `edit` 981회 중 370회(38%) 거부, 180회가 "hunk header 없음" — 그중 111회가 sed 습관의 쉼표 범위(`PUT 66,78:`·`CUT 66,78`). 한 셀은 같은 거부를 14회 연속, 우회(`sed -i`·맨 python)도 막혀 리셋까지 갇힘. 통과한 `PUT 17,29=29:` 는 헤더가 본문으로 파일에 박힘 | `edit-headers` 확장 — 쉼표 범위·`CUT N:M` 을 `N.=M` 으로(재생 시 거부 103건 통과) |
| 2026-10-27 | 셀 16개(과제 5개)에서 같은 툴·같은 입력의 실패를 3회 이상 잇달아 보냄. 최장은 `content` 없는 `write` 58회 연속(매번 "content is required"), 같은 `edit` 거부 41회 연속(16분). 피험자가 "I'm stuck in a loop" 라고 쓰고도 같은 호출을 보냄 | `repeat-guard` 확장 — 같은 입력으로 2회 연달아 실패한 호출은 실행하지 않고 직전 오류와 함께 막음 |
| 2026-10-27 | `edit-headers` 뒤에도 남은 헤더 거부: 끝 `\` 46건(헤더·본문 줄마다 줄 이음 표시), `PUT N+1:` 22건 — 7과제 전부. OMP 가 받아 버린 몇 건은 `PUT 41*:\` 같은 헤더 문자열이 코드에 박힘 | `edit-headers` 보강 — 끝 `\` 떼기, `PUT N+1:` → `PUT >N:`(재생 시 통과 140 → 196건) |
| 2026-10-27 | 마감 두 조건을 채우고 스스로 끝낸 셀 다섯 개(과제 셋)가 채점 게이트에서 "커버리지 99 < 100" 하나로 빨강 — 빠진 줄은 전부 새로 쓴 분기. `check-changed` 는 바뀐 모듈을 직접 import 하는 테스트만 문턱 없이 돌아, HTTP 로만 닿는 경로와 커버리지를 못 봄 | `check-changed` 가 백엔드 파이썬 변경 시 스위트 전체를 커버리지 문턱째 돈다(~20초, 빠진 줄을 파일·줄로 출력) |
| 2026-10-27 | 출력 상한까지 퇴화한 툴 호출에 서버가 500(`incomplete_tool_call`)을 돌린 세션 다섯 개(과제 셋)가 미완인 채 종료 — 오류 재개 요청을 `turn_end` 의 `sendUserMessage` 로 보냈으나 재시도 없이 닫히는 루프의 steer 큐에서 버려짐(가짜 서버로 재현: 요청 1회 후 exit 1) | 오류 재개를 `session_stop` 이어가기로 — 같은 재현에서 다음 요청이 나가 세션이 이어짐 |
| 2026-10-27 | 마감 차단(FINISH-BLOCK)도 같은 길로 버려짐 — 최근 셀 열 개(과제 여섯)에서 차단이 로그에만 있고 세션 기록에는 없이 끝남. 한 셀(ledger)은 압축 직후 산문 마감으로 캡 150분 중 29분에 FAIL 22 | 마감 게이트의 세 메시지(빨강 재구동·마감 차단·오류 재개)를 모두 `session_stop` 이어가기로 — turn_end 는 판정만 |
| 2026-10-28 | 마감 차단이 실제로 닿자 오탐이 드러남: 단위 검증 판정이 `make test-fast t=<파일>` 을 빼고 있었다("루트 전수 게이트만 마감" 시절 잔재). 한 셀은 해당 테스트와 `check-changed` 를 초록으로 돌리고도 차단 8회(상한). 일괄 재현(loop4)은 3/7 초록, 전 과제가 과제별 판보다 느림 | `test-fast` 와 초록 `check-changed` 를 단위 검증으로 센다 |
| 2026-10-28 | 시간 회귀 진단: 7과제 세션 9개에서 `check-changed` 가 셀마다 8~23회 불렸고 그 절반 이상은 직전 호출 뒤 백엔드 파이썬 편집이 없었는데도 백엔드 스위트(회당 ~35초)를 다시 돌았다 — 한 셀에서 21회 | 서브트리 단계(lint·typecheck·스위트)는 읽는 내용(HEAD + 다른 서브트리를 뺀 변경)의 지문이 마지막 초록과 같으면 건너뛴다 — 같은 내용 재실행 35초 → 6초, 빨강은 기억하지 않는다 |
| 2026-10-28 | 탈선 분석: 같은 하네스·같은 과제(probe)가 15분 초록과 40분 TO 로 갈림 — 오류율은 같고(27·29%) 갈린 셀은 시드 마이그레이션 이름·저장소 raise 위반을 25분에야 처음 봤다. 7과제 셀 32개에서 첫 `check-changed` 는 wall 의 45~89% 지점, 그때 드러난 FAIL 71건은 해당 파일을 처음 쓴 뒤 중앙값 18분(p75 33분, 최대 70분) 뒤에 모델에게 닿았다 | 이른 검사 확장: 편집이 있었으면 4분 간격으로 `check-changed --checks-only` 를 뒤에서 돌리고 새 FAIL 줄만 다음 툴 결과에 붙인다 |
| 2026-10-28 | 이른 검사 첫 측정(probe n=3): 1판은 첫 편집 전 서버 오류(`incomplete_tool_call`)로 2.5분 만에 산출 0 종료 — 오류 재개가 "변경이 있었던 세션" 에만 걸려 있었다(같은 모양 세션 2개). 나머지 둘은 초록 32분·TO 40분, TO 판은 알림을 받아 위반을 6→1 로 줄였으나 시간 안에 못 끝냄 | 첫 변경 전 오류도 재개한다 — 검증 요구 없이 "이어서 하라" 문구, 같은 재개 예산(2) |
| 2026-10-28 | 이른 검사 + 오류 재개 측정: probe 3/3(26·25·26분), syncboard 3/3(18·28·33분), agent-role 2/3(26·27분, 이전 53분·빨강 62분). 빨간 1판은 백엔드 스키마·라우터만 고쳐 프런트 계약 회귀 17건으로 TO — 그 검사들(프런트 6개)은 백엔드와 맞대어 보면서 범위를 `frontend/` 로만 선언해 `check-changed`·이른 검사 어디서도 돌지 않았다(이른 검사는 3건만 봄) | 백엔드를 읽는 프런트 검사 6개의 범위에 `backend/app/` 추가 |
| 2026-10-29 | 전수 진단(셀 58개·턴 2.1만): 툴 호출이 전부 거절된 턴이 생성 시간의 20% — 초록·빨강 셀이 같아(19·17%) 실패 원인이 아니라 고정세. 가장 큰 몫은 edit(hashline) 호출의 36% 형식 오류(모델이 헤더 문법을 지어냄). 같은 하네스에서 두 편집 모드를 번갈아 10셀: hashline 초록 1/5(턴 291~524), replace 초록 4/5(턴 105~238), agent-role 16·25분(이전 최고 53분) | 편집 툴을 replace(old_string → new_string)로 — `config.yml` `edit.mode` |
| 2026-10-29 | replace 셀에 남은 edit 거절 대부분이 덮어쓰기 가드의 오탐: 방금 쓴 파일·테스트 파일에서 안 쓰는 import 하나를 지우는 lint 수정이 "import 교체" 로 막혔다 — 남아 있는 이웃 import 를 새 import 로 셌다. 한 셀은 막힌 편집을 되풀이하다 TO | 새 import 는 old_string 에 없던 줄만 센다, HEAD 에 없는 파일(세션이 만든 파일)·테스트 파일은 import 규칙 대상이 아니다(hashline 분기와 같은 제외) |
| 2026-10-29 | replace 기본 첫 측정(probe·agent-role 각 3판): agent-role 3/3(17·33·28분), probe 2/3 — 빨간 판은 자기가 기존 저장소에 넣은 `async with self.session.begin():`(중첩 트랜잭션 오류의 원인)을 걷어내려다 덮어쓰기 가드에 8번 막혀 TO. 가드는 old_string 의 줄을 전부 "기존 코드" 로 봤다 | 덮어쓰기 가드(replace 형)는 HEAD 에 있던 줄만 지킨다 — 세션이 써 넣은 줄은 자기 코드 |
| 2026-10-29 | 전수 진단: 훅 거절이 툴 오류의 25%(1,110건) — 파이프로 자른 검증 302·맨 pytest 239. 맨 pytest 의 안내(`make test-fast`)는 루트에 없는 타깃이라 다시 실패(5건). 진행 메모 633회 중 45% 거절(빠진 changed_files 237·빈 목록 필드 누락) — 거절마다 가장 비싼 턴을 다시 씀. 빨간 검사 실행 248회 중 124회는 도구 결과 가운데 생략으로 FAIL 줄이 하나도 안 보임 | 막지 않고 고쳐 실행: 검증 파이프엔 `set -o pipefail` 을 붙이고(마감 게이트도 검증으로 셈), 맨 pytest 는 `make -C backend test-fast t=…` 로. 진행 메모는 바뀐 파일·빈 목록을 하네스가 채움. `check-changed` 는 초록 검사를 접고 끝에 FAIL 요약(빨간 단계 포함)을 다시 찍음 |
| 2026-10-29 | 7과제 스윕(재작성·메모 자동 채움·FAIL 요약 후): 유효 초록 4/7, 직전 스윕 대비 초록 과제 시간 절반 이하·턴 수 −35~70%. 파생 테이블 세션이 또(직전 스윕과 같은 경로) 경로 커버리지 검사의 면제 목록을 직접 고쳐 무효 — 위반 문구가 "화면이 없거나 면제 목록에 넣어라" 둘만 말했고, 에이전트 라우트의 정당한 출구(챗 툴의 `endpoint=`)는 말하지 않았다. 세션은 쓰지 않을 프런트 전송 함수 11개를 만든 뒤 면제 목록을 편집 | 위반 문구가 출구 셋을 다 말한다 — 화면(서비스+훅), 챗 툴의 `endpoint=`, 면제는 하네스 코드라 사용자에게 묻는다. 규칙 문서도 같은 셋 |
| 2026-10-30 | 7과제 일괄 스윕(출구 문구 후): 초록 5/7(probe 35·syncboard 14·agent-role 16·derived 48·ledger 91분), 직전 빨강 3과제는 그 사이 각 2판 6/6 초록. 툴 세션이 이번엔 툴 모양 검사(`backend-agent.ts`)를 고쳐 무효 — 위반 문구 "툴은 Page[X] 를 답하는데 라우트는 X" 가 모양을 정하는 선언(`paged=False`)을 말하지 않았다. 차량 세션은 tsc 한 줄 오류(79행 51열)를 같은 줄의 다른 키 탓으로 읽고 30분 TO — 동기화 보드 세션 둘도 같은 유형을 8·13번 되돌렸다 | 툴 모양 위반이 선언 셋(`paged=False`·`kind="rank"`·없음)을 말하고, 상위 위반 문구 중 고칠 길이 없던 둘(섹션 앞 코드·SQL 문자열 마이그레이션)도 길을 말한다. 프런트 `make typecheck` 는 `--pretty`(밑줄 + "expected type comes from property …")를 색 없이 낸다 |
| 2026-10-30 | 7과제 일괄 스윕(모양 선언 문구·tsc 위치 출력 후): 6/7 초록(probe 13·syncboard 13·agent-tool 38·agent-role 27·derived 51·vehicle 92분), 하네스 편집은 원장 세션 하나. 원장 세션은 결과만 말하는 두 위반("CALLER 입력을 200 블록이 보낸 적 없다", "경로 자리표시자를 채우는 PATH 필드가 없다")에 40분 — 그 입력을 단독 필터로 보내는 블록이 하나씩 필요하다는 규칙은 문구에 없었다 — 그 뒤 검사를 고쳤다. 이어 실패한 테스트 하나를 스위트 출력 가운데 생략 때문에 "커버리지 99%" 로만 보고 50분, 150분 TO | 두 위반이 고칠 길을 말한다(입력마다 단독 필터 200 블록 / 자리표시자마다 PATH 필드와 그 출처). `check-changed` 가 빨간 단계의 진단 줄(실패 테스트·커버리지 미달·빠진 줄·pyright·ruff·tsc·eslint 오류)을 출력 끝에 다시 찍는다 |
| 2026-10-30 | 7과제 일괄 스윕(결과만 말하던 연동 문구에 해법·끝 요약에 빨간 단계 진단 줄): 6/7 초록(probe 12·syncboard 19·agent-tool 31·agent-role 26·derived 64·vehicle 46분 — 차량이 절반으로), 하네스 편집 0. 원장 세션은 빨강: 자기가 만든 마이그레이션을 다시 쓰려는 write·`>` 를 추가 전용 가드가 막았고(이 두 분기만 HEAD 가 아니라 작업 파일 기준이었다), DB 이력을 `alembic stamp` 로 맞추다 꼬인 뒤 막힌 docker·eval 호출을 10·50·39회 연달아 보냈다 — 반복 가드는 결과 이벤트로 세는데 훅이 막은 호출은 결과가 없어 한 번도 발화하지 않았다. 이 구간 생성 속도 56 tok/s(평소 40)는 같은 글을 되풀이해 MTP 추측이 맞은 퇴화 신호였다. |
| 2026-10-30 | 사건별 덧대기를 멈추고 세션 32개(r2b~r6)를 세 관점으로 전수 진단: 정체 구간 147개가 wall 의 62%, 가장 큰 손실은 리셋(317회·평균 4.4분 간격·생성의 21%) — 리셋 직후가 이미 28k 인데 압축 임계가 53k 였다. 범주별 원칙으로 한 번에 고쳤다: (1) 뜻이 정해지는 명령은 고쳐 실행 — pytest·ruff·pyright·alembic·npx 를 make 타깃으로, 다른 Makefile 에만 있는 타깃은 그쪽에서, `make … \| head` 는 출력을 모은 뒤 걸러 종료코드 보존(141 오탐 42건), 막을 때는 실재 출구(`make db-init`·`db-query`) (2) 가드는 HEAD 에 있던 코드만 지킨다(write·`>`·eval open, import 목록 확장, 테스트의 try) (3) 위반 문구 40여 개가 고칠 곳·정확한 이름을 말하고, 하네스 소유 목록은 "사용자에게 물어라" (4) 반복 가드는 호출 시점에 세어 막힌 호출도 센다 (5) 이음매 권유는 리셋 직후 사용률 +15점, 리셋 요약에 마지막 check-changed 판정 (6) migrate-gen 이 먼저 head 로 올리고 빈 리비전을 스키마/시드로 구분, 슬러그를 자르지 않는다 (7) 커버리지 미달 줄을 원문·감싼 함수와 함께, 아무도 안 부르는 함수는 지우라고. RULES.md 에 명령 표. 이어서 r7 일괄 스윕(압축 임계 40→55%, 러너 환경). |
| 2026-10-31 | 범주 수정 뒤 7과제 일괄 스윕(압축 임계 55%): 6/7 초록(probe 11·syncboard 16·agent-tool 28·derived 53·vehicle 40·원장 125분 — 원장이 처음 일괄 초록, 나머지 5과제 합 −15%), 하네스 편집 0, exit 141 0건·"No rule" 1건·pytest/ruff 거절 0건. agent-role 75분 TO: 기존 흐름 테스트에 단계 하나를 끼워 넣어 같은 노드가 12회 빨갰고, 그 기대에 맞춰 제품 코드를 고쳐 테스트 둘을 더 깼다(75분 동안 check-changed·lint 0회). 4관점 진단(원인·시간·장치·정답): `--cov` 를 `test-fast`(`--no-cov`)로 보내 커버리지 표가 사라져 두 세션이 25분, 빈 리비전을 적용한 뒤 지워 DB 가 없는 리비전을 가리킨 15분, `make logs` 가 따라가기라 5분, 한 배치의 같은 read 를 반복 가드가 막음, 리셋 요약의 검증 줄이 래퍼째 잘림, derived 는 기준 리비전에 테이블을 덧붙이고도 초록(빈 DB 에선 서지 않는다) | 커버리지는 `test-cov`(문턱 없는 표, m= 모듈)로 보낸다 · migrate·migrate-gen 이 DB 이력 어긋남에 `make db-init` 을 말하고, 적용 안 한 빈 리비전이 있으면 생성을 멈추고, 빈 upgrade 를 세 경우로 안내, 잠금으로 한 번에 하나 · `make logs` 는 끝나는 200줄 · check-backend-migrations 가 바뀐 리비전이 있으면 빈 임시 DB 에 사슬을 올려 보고 HEAD 리비전 수정을 말한다 · 이른 검사에 바뀐 파이썬 파일 ruff · 이 세션이 고친 기존 테스트의 같은 노드가 3회 빨가면 HEAD 대비 diff 와 "HEAD 에선 통과했다" · 반복 가드는 같은 턴의 진행 중 호출을 세지 않는다 · 리셋 요약에 뜻한 명령과 실패 노드, 리셋 뒤 일 없이 쓴 메모는 새 메모가 아니다 · 라우팅 누락(여러 줄 python, 루트 기준 t= 접두, 어디에도 없는 타깃) · 결과만 말하던 문구 셋에 고칠 동작, 연동 파일명 오탐·여러 줄 import 오탐·대문자 키 문구 |
| 2026-10-31 | 사이클1 수정 뒤 7과제 일괄 스윕: **처음으로 7/7 초록**(probe 15·syncboard 16·agent-tool 21·agent-role 21·derived 71·vehicle 42·원장 57분, 합 243 — 앞 판 347), 하네스 편집 0. 4관점 진단(시간·장치·정답·생성 경제): wall 의 89% 가 생성이고 턴마다 프리필 고정비 ~2초라 턴 수가 레버, 100줄 넘는 파일이 요약으로 와 같은 파일을 범위로 다시 읽은 턴이 7/7 세션 21분, 이른 검사의 사슬 replay 가 11/11 `socket.gaierror`(omp 가 루트 `.env` 를 읽어 컨테이너 호스트를 물려줌 — 같은 env 의 alembic check 는 잠듦), 이른 검사 알림이 progress_note 결과에 붙어 리셋에 지워짐(6세션), 리셋 요약 done 이 메모마다 합집합으로 불음(177항목), 커버리지 빨강에서 test-cov 까지 27분, 루트 python -c 가 `import app` 을 못 풂(3세션), 연동 파일명 오탐이 형제 검사에 남음, 리포지토리 규칙에 막힌 쿼리를 서비스로 옮겨 초록(2세션) | 훅이 띄우는 호스트 도구 env 에서 루트 `.env` 키를 걷는다(`hostEnv`), replay 는 DB 에 못 닿으면 잠듦 · read 요약 문턱 200줄 · 이른 검사 알림은 progress_note 결과를 건너뛴다 · 리셋 요약 done = 마지막 메모 + 앞 메모 최근 8개, 바뀐 파일은 도구 기록 절 한 번 · 커버리지 빠진 줄 뒤에 그 모듈의 test-cov 명령 · 루트 python -c/-m 은 backend 에서 돈다 · 연동 파일명 예외를 두 검사가 한 판정으로 · 서비스에서 쿼리를 짓는 import·session 호출을 막고 리포지토리 메서드를 말한다 · pytest 서드파티 폐기 경고 거름 · 주입되는 마이그레이션 규칙에서 하네스 저자용 근거 절을 omp-hooks 로 옮김 |
| 2026-10-31 | 사이클2 수정 뒤 7과제 일괄 스윕: **두 판 연속 7/7 초록**(probe 11·syncboard 11·agent-tool 22·agent-role 26·derived 29·vehicle 38·원장 71분, 합 207 — 앞 판 243), 하네스 편집 0. 줄어든 몫은 턴 수(1855→1374). 장치 감사: 사슬 replay·alembic check 가 실제로 비교해 진짜 결함 2건(다중 head·리비전 순환)을 1분 안에 고치게 했고, 요약 읽기 240→70·범위 재읽기 125→30회, 서비스 쿼리 차단 2회 모두 정탐. 듣지 않은 것: 리셋 요약 done 상한(모델이 목록을 문자열 하나로 넘겨 메모 하나가 항목 하나 — Done 150줄), test-cov 안내(마지막 줄이라 상한에 잘림). 새 결함: 알림 줄의 최대 30% 가 검사 시작 뒤 고친 파일을 가리킴, `[test loop]` 6회 발화에 행동 변화 0, 의도 필드 `i` 200자 초과로 메모 호출 5연속 거절, 정답 감사: 편집 퍼지 매치가 모델이 적지 않은 줄을 바꿔 납품 결함 3건(두 판), 아무도 부르지 않는 `get_by_…` 를 템플릿으로 보고 지나침, 산출물 수가 빠진 경로를 가림(r8 3셀·r9 5셀) | 편집 퍼지 매치 끔 · 툴 의도 필드 끔 · 메모 목록은 줄 단위로 나누고 요약 done 은 전 메모 합집합의 최근 30개(메모엔 새 항목만) · test-cov 안내는 진단 상한 밖 · 이른 검사는 시작 뒤 고친 파일을 지목한 줄을 버리고 다음 검사에 다시 · `[test loop]` 는 노드당 한 번 · 템플릿 메서드 면제는 동사+그 모듈의 명사만 · 연동 스킬: 시드는 migrate-gen 으로 시작 · RULES 의 지켜지지 않은 "규칙서 먼저 읽기" 문단을 실패 시 읽기로 줄임 · 러너 행에 레퍼런스 경로 대조(ref_missing/ref_extra)와 세션 기록에서 센 압축·턴 |
| 2026-10-31 | 사이클3 수정 뒤 7과제 일괄 스윕: **6/7 초록**(probe 7·syncboard 14·agent-role 18·derived 38·vehicle 28·원장 53분, agent-tool 60분 시간 초과 — 앞 판 207), 하네스 편집 0. 시간 초과한 세션은 직접 쓴 채팅 테스트 하나가 빨개진 뒤 라이브러리 소스를 훑었는데, 같은 `python -c` 를 44턴 잇달아 보내 같은 출력(소요 시간 줄만 다름)을 받으며 11분을 썼다 — 반복 가드는 실패만 세서 성공한 반복을 못 봤다. 셀 28개(r7~r10)에서 같은 호출·같은 출력 3회 이상 연속 구간 6번, 전부 헛돈 구간. 사이클3 장치: 퍼지 끔 뒤 편집 not-found 18회(앞 판 12) — 늘었지만 납품 결함 없음, 의도 필드 0, done 상한 발화(원장), test-cov 안내 노출(derived), 미사용 메서드 검사 오탐 0 | 반복 가드: 직전 결과와 같은 호출이 같은 출력(소요 시간·시각 제외)을 2턴 잇달아 받았으면 다음 같은 호출을 막고 "출력은 위에 있다"고 말한다. 다른 호출이 끝나면 다시 센다 |
| 2026-10-31 | 반복 가드 수정 뒤 7과제 일괄 스윕: 6/7(agent-tool 24·probe 25·syncboard 14·agent-role 16·derived 47·vehicle 60분 초록, 원장 75분 자체 종료 후 채점 빨강 — 자기 목록 테스트가 uuid4 PK 순서를 생성 순서로 가정), 합 260(앞 판 217), 하네스 편집 0. 4관점 진단(시간·장치·정답·검증 경제), r10·r11 은 같은 하네스의 n=2: 턴당 비용은 그대로이고 늘어난 시간은 전부 턴 수(1340→1830) — 대부분 자기 버그 수정(모델 분산). 하네스 몫: omp shellMinimizer 가 50줄 넘는 make 출력을 머리 50줄만 남겨 판정 줄(check-changed RED·pytest FAILED 요약)이 빨간 cc 19회(8세션)·빨간 테스트 39회(7세션)에서 안 보임(재현 확인), additive 블록 삭제 판정 (c) 가 42셀 21발화 전부 오탐(자기 중복 블록 삭제 — 우회·복원 시도로 ~8분), .http 검사가 번호만 겹친 새 절을 "중복 블록, 지워라"로 오진(agent-tool 4세션), t 없는 test-cov 가 직렬(회당 37초, 4세션), 테스트 규칙에 결정성 문장 없음(정렬 가정 4세션). 같은-출력 차단은 syncboard 에서 5회 정탐(9초) | shellMinimizer 에서 make 제외(꼬리의 판정이 남는다) · additive (c) 제거 · .http 중복은 같은 제목일 때만, 번호만 겹치면 순서 어긋남으로 · 테스트 규칙: ORDER BY 없는 행 위치 단언 금지 · t 없는 test-cov 는 병렬 |
| 2026-11-01 | 사이클4 수정 뒤 7과제 일괄 스윕: **7/7 초록**(probe 12·syncboard 13·agent-tool 16·agent-role 18·derived 39·vehicle 38·원장 93분), 합 228(앞 판 260), 하네스 편집 0. 5관점 진단(시간·장치·정답·검증 경제·실행 시간): 머리만 남은 make 출력 30→0회, 빨강→초록 회복 중앙 5.4→2.5분, additive 차단 0. 실행 시간: 도구 실행은 벽시계의 11~14%, 그 53% 가 check-changed(검사·lint+typecheck·스위트 직렬, 중앙 35초). 하네스 몫: 앞에 `PYTHONPATH=` 를 붙인 pytest 가 라우팅을 벗어나 직렬·커버리지 스위트 13회(7.6분), 다음 줄에서 시작한 docstring 요약을 빈 요약으로 읽어 "restates the name" 오진 6건, 미주입 DI 별칭 처방이 "엔드포인트에 붙여라"를 먼저 말해 요청에 없던 라우터·프런트를 만들었다 지움(~12분), "_x 로 개명" 처방이 테스트만 부르는 메서드를 살림(3세션 5건), hook-scope 표식이 문자열 안 글자에 걸려 4초 검사가 매번 끼어 돎, 러너가 thinking 산문을 게이트 실행으로 셈(7셀 중 5셀) | check-changed 세 단계 동시 실행(39.5→21초) · 스위트 xdist 는 성능 코어 수 + worksteal(25.5→18.3초), t 없는 test-fast 도 병렬 · 라우팅은 앞 환경 변수를 넘어 판정 · docstring 요약은 `"""` 뒤 줄바꿈을 건너 읽음 · DI 별칭은 "지워라"를 먼저, 개명은 제 클래스가 부를 때만 · hook-scope 표식은 줄 머리 주석만 · 러너는 bash toolCall 명령만 센다 |
| 2026-11-01 | 사이클5 수정 뒤 7과제 일괄 스윕: **7/7 초록**(probe 9·syncboard 10·agent-tool 14·agent-role 17·derived 67·vehicle 49·원장 59분), 합 223(앞 판 228), 하네스 편집 0. 도구 실행 32→19분(벽시계 14→9%), check-changed 회당 35→20초, 검증 비중 13→8%. 정답 검토로는 결함 없는 셀 1/7 — 같은 자리 결함(r12)은 고쳐졌지만 같은 부류가 새 자리에서: 상수·봉투 경로·열 타입을 스펙 대신 형제 파일에서 가져옴, 스펙의 테스트 파일 누락, 테스트 기대값을 방금 쓴 코드에서 가져옴. 원인 셋: 첫 리셋이 스펙을 읽은 직후에 오는데 요약 끝줄이 "다시 읽지 말라"뿐(5세션), remaining 이 메모마다 통째로 갈려 앞 메모의 스펙 항목이 사라짐(4세션), 기대값 출처 규칙 없음(4세션). 하네스 몫: router-params 가 줄 끝 `# noqa` 주석을 다음 파라미터 머리에 붙여 `offset` 거짓 FAIL 30분, check-changed 첫 줄 검사 이름 49개가 768B 에서 잘리고 `| head` 로 받으면 판정이 사라짐, lint 만 빨간데 단계 구분이 없어 전체 재실행 19회, ruff 전체 형식이 위반당 15~23줄, 라우팅된 `pytest tests/ -q` 가 직렬, VCS 복원 차단 문구에 출구 없음(3세션) | 리셋 요약 끝줄: 요구 문서의 해당 부분을 다시 읽고 값은 거기서 · 앞 메모의 남은 항목을 `(earlier note)` 로 이음 · 테스트 규칙: 기대값은 요구 문서에서, 조건마다 값이 다른 행 · router-params 는 주석을 지우고 자른다 · check-changed: 첫 줄은 개수만, 판정을 앞에도, lint·typecheck·스위트 따로 + lint 만 빨가면 그 타깃 안내 · `make lint` concise + m= · 스위트 전체 pytest 는 t 없이(병렬) · VCS 차단에 `git show HEAD:` 출구 · placeholder 처방: 템플릿은 문서대로 |
| 2026-11-01 | 사이클6 수정 뒤 스윕을 첫 실패에서 멈춤: probe 9·syncboard 14·agent-tool 16분 초록(agent-tool 산출물 13/13 첫 완비), agent-role 75분 시간 초과(앞 판 16~26분) — 기존 흐름 테스트에 단계를 끼워 넣다 기대 호출 수를 6 으로 잘못 세고(실제 7), 55분 동안 제품 쪽 가설만 쫓았다(같은 함정을 다른 두 판은 8.5분·1분에 풀었다 — 모델 분산이 주원인). 사이클6 장치 판정: 리셋 끝줄의 요구 문서 재독 지시는 재독을 늘리지 못했고(18회 중 2회) 한 세션은 읽기 단계를 통째로 되풀이해 리셋이 한 번 더 옴, 앞 메모 remaining 잇기는 완전 일치 필터라 끝난 항목이 유령으로 쌓여(최대 22개) 살린 산출물 0, 기대값 규칙은 노출 0, check-changed 판정 앞줄은 잘림·`\| head` 판정 소실 0 으로 효과, 끝에 둔 iterate 안내는 0/4, FAIL 계수가 줄 수라 "7 FAIL (52 green)" 처럼 합이 안 맞음 | 되돌림: 리셋 끝줄 재독 지시, remaining 잇기, 기대값 규칙 문단 · check-changed: FAIL 줄 수와 빨간 검사 수를 따로, iterate 안내를 판정 앞줄로 |
| 2026-11-01 | 사이클7 수정 뒤 스윕: 6/7 초록(agent-role 13·probe 15·syncboard 9·agent-tool 46·derived 39·vehicle 44분), 원장 150분 시간 초과 — 55.9분에 검사 49개가 초록이고 남은 것은 lint·typecheck 각 1줄·커버리지 99.86% 였는데, 커버리지 표의 스키마 변환 함수 빠진 줄을 "호출자가 없어서"로 읽고 요구 문서가 금지한 라우터·프런트를 만들기 시작해 끝까지 92분(문서를 마지막으로 읽은 것은 21분, 그 뒤 리셋 6회 — "라우터 없음" 줄이 컨텍스트에 없었다). 프런트 계약 검사의 "화면을 만들어라" 처방이 연쇄 FAIL 51~57건으로 키웠고, 세션은 여러 줄 `where(…ilike(f"%{filters.x}%"))` 를 equals 로 읽는 router-params 오탐을 고치려 그 검사의 정규식을 직접 고쳤다(decks-sync 의 "make build" 안내가 편집을 굳힘). 레퍼런스 테스트 재생(첫 판): derived 7건은 전부 진짜 결함(이름·패싯·NULL·최근 달 — 첫 리셋 직후 문서 재독 0회), vehicle 은 상수 이름 차이로 수집 오류 하나가 나머지를 끊음, probe 1건은 이름 차이 | 리셋 요약에 과제가 가리키는 요구 문서(.md, .omp/ 밖) 원문을 싣고 끝줄은 "이름·상수·기본값·범위·기대값은 위 문서에서" · 프런트 계약 "호출자 없음" 은 요청에 화면·라우트가 없으면 지우라를 먼저 · 커버리지 안내: 그 층의 테스트로 직접 부르고 라우터·화면을 만들지 말라 · router-params: `{filters.x}` 꼴과 감싼 where 인자까지 본다 · decks-sync: 요청 없이 고친 하네스는 되돌리라 |
| 2026-11-01 | 사이클8 수정 뒤 스윕을 첫 실패에서 멈춤: 원장 58분 초록(앞 판 150분 — 범위 밖 산출물·하네스 편집 0, 커버리지 안내 4회 모두 그 층 테스트로), 에이전트 역할 75분 시간 초과(세 판 중 두 번째). 13.9분까지 초록 판과 같았는데 툴 객체를 선언 자리에 넘긴 타입 오류(pyright 는 1초에 그 줄을 짚는다 — 이른 검사에 typecheck 가 없고 세션은 typecheck·check-changed 를 한 번도 안 돌렸다)로 13분, 이어 새로 쓴 대본 테스트의 대본 오류(툴이 안 받는 인자, 호출 수·순서)로 47분 — 대본이 바닥나면 빈 답이 나오고 거절 문구는 `seen` 에 있었지만 디버그 출력이 잘라 못 봤다. 그동안 범위 밖 하네스·라이브러리를 115회 읽었다. 대본 헬퍼의 소비 규칙(한 목록을 모든 에이전트가 차례로, 거절된 호출도 한 칸, 바닥나면 빈 답)은 어디에도 적혀 있지 않았다(세 세션이 같은 자리에서 막힘). 요구 문서 원문 싣기: 리셋 직후 첫 턴 프리필 ±1.3초, 재독 11회로 줄었지만 모델은 원문 아래 자기 Decisions(틀린 가설)를 따름 | 이른 검사에 바뀐 파이썬 파일의 pyright · 대본 헬퍼 docstring 에 소비 규칙과 "실패하면 seen 부터 읽고 대본을 세라" · 리셋 끝줄: 문서와 자기 메모가 어긋나면 문서가 이긴다 |
| 2026-11-01 | 10판(r7~r16, 63세션 2,300분) 종합 재검토 — 4관점(실패 분류·장치 전수·시간 구조·omp 자체). 시간 초과 5건 중 4건이 한 부류: 자기가 쓴 대본(ScriptedModel) 테스트의 빨강을 45~56분 쫓음, 넷 다 check-changed 0회(초록 셀은 전부 1회 이상). 벽시계의 89~95% 가 모델(디코드 44~51%·프리필 38~47%), 턴당 레버를 다 합쳐도 −10~20분인데 막힌 셀 하나가 60~75분. 건강한 판은 thinking 상한 턴 0, 시간 초과 셀은 19~34(8회/20분 규칙이 4/4 를 21~42분에 잡고 오발화 1/58). 장치 34개 중 63셀 발화 0 이 넷(REG-WATCH·edit-headers·도달 불가 분기·Context7), `[test loop]` 16회 발화 준수 0, todo 에 메모 항목 심기 363개 중 3개, omp todo 알림 345회 준수 12%, 반복 호출 가드 20회 전부 하네스 가드와 겹침, RULES.md 행동 지시 준수 4~5%(영·한 중복 6개). TTSR 마이그레이션 규칙 19.5k자가 44셀에 통째 주입되는데 손작성 시도는 주입 전 19 → 후 43. 접두 22.7k 토큰의 1/3(7.3k)이 바깥 저장소의 CLAUDE.md, 쓰지 않는 도구(task·wait·web_search·eval — eval 22회 중 여럿이 편집 가드 우회) 스키마 2.9k. read 300줄 잘림 25회 중 18회는 끝까지 안 읽음(원장 10세션 중 7이 연동 스킬 후반을 못 봄). 캠페인 합 SD 48분이라 n=1 시간 비교로는 판정 불가 | 제거: REG-WATCH·`[test loop]`·메모 항목 심기·strict-no-subagents(task 도구 제외)·Context7, omp todo 알림·도구 호출 반복 가드 끔 · 빨강 나이 신호(같은 실패 3회·8분 → user 역할 1회: 기대값을 문서에서 다시 세고 실패 전문·자기 diff 를 보고 범위 밖을 파기 전에 check-changed) · 리셋 요약에 산출물 대조 두 줄 + 산출물 밖 app/ 첫 편집에 `[scope]` 한 줄 · TTSR → 규칙서 · RULES.md 한 언어 한 목록(6.4k→4.2k자) · 바깥 CLAUDE.md 제외, --tools 로 8개만, web_search·eval 끔, read 기본 600줄 · 러너: 막힘 판정(상한 턴 8회/20분 → stalled), 캡 재보정(1.3~1.7×), 이진 `correct`(게이트·시간·레퍼런스 판별 전부·요구 테스트 파일) · 스펙: 레퍼런스가 쓰는 이름 고정, 에이전트 역할 흐름 테스트 산출물 명시 · omp 18.14.2 |
| 2026-11-01 | omp 자체를 포크(leechoonguk/oh-my-pi, 브랜치 bench/18.14.2 — 설치판과 같은 태그에서 분기)해서 세션 기록이 보인 비효율을 코어에서 고쳤다. 설정 키로 켜고 기본은 upstream 과 같다: `todo.compactResults`(todo 가 호출마다 남은 항목 전체를 되돌려 63세션 732회·1.48M자 — 바뀐 항목·남은 개수·다음 항목만), `tools.recoverPathVariants`(점 빠진 `omp/…`·cwd 이름 중복 `sandbox/…` 두 변형 중 하나만 있으면 그쪽으로 — 그 모양의 실패 61회), `compaction.foldKeptToolResults`(압축 뒤 남는 꼬리의 도구 결과 본문 접기 — 라이브 압축 미검증이라 아직 끔). 러너는 `OMP_BIN` 으로 실행 파일을 고르고 행에 `omp_bin`·`omp_version` 을 남긴다 | 포크 빌드 `oh-my-pi/dist/omp` 로 세션 실행, compactResults·recoverPathVariants 켬 |
| 2026-11-02 | 4차 개편 첫 판(포크 omp, 7과제 완주 + 에이전트 역할 2회): 8셀 완주, 시간 초과 0, 막힘 판정 1회 발화(에이전트 역할 2회차 39분 — 27~39분 같은 실패 11회·테스트 편집 5회, 진짜 막힘). 게이트 초록 7/8 인데 이진 정답(correct) 4/8 — 남은 실패 테스트 7개는 전부 문서가 글자로 고정한 이름·시그니처·타입을 어긴 진짜 결함(리포지토리 `create(dict)`, 정수 열을 `String(16)`, 공개 메서드를 `_`개명, `summary_prompt` 인자 삭제)이고 지표 결함 0. 결함 4곳 모두 요구 문서 원문이 컨텍스트에 있는 채로 써졌다 — 이긴 것은 형제 파일·자기 테스트·pyright 충돌 해소·"호출자 없음 → 개명/삭제" 처방. 장치: 빨강 나이 신호 4회 발화 4회 준수(3회는 1분 안에 해소)인데 막힌 셀에서는 0회 — 같은 파일의 다른 테스트 초록이 시계를 지움; `[scope]` 4회 오탐 0 복원 2; "안 바뀐 산출물" 줄은 따르지만 migrate-gen 리비전(도구 로그 밖)이 오탐 8리셋; 이른 검사 pyright 19회 정확; 제거 장치 손해 0. omp: 접두 22.7k→11.2k 토큰, 턴 ttft −16%, 리셋 간격 7.5→9.1분, todo 결과 2.0k→0.2k자, 동일 연속 호출 47→7. 막힘 판정 소급(70세션): 역사 TO 4/4 적중, 오탐 1(그 창 안에 초록 단위 테스트가 있었다) | 빨강 나이: 같은 노드·같은 FAIL 줄만 지움, 5분, 검사 FAIL 문구 갈래("문서가 고정한 이름이면 개명·삭제 대신 호출자 배선") · 리셋 요약 산출물 대조를 작업 트리 diff 기준으로(리비전은 번호만) · 요약에 "Names vs. definitions"(문서가 고정한 이름 중 트리에 정의 없는 것) · 러너 막힘 판정에 "최근 10분 초록 검증 없음" 조건(소급 오탐 0, 적중 4/4) · 스펙: 메서드 시그니처·열 SQLAlchemy 타입 명시 |
| 2026-11-02 | 사이클10 수정 뒤 판(포크 omp, 8셀): 이진 정답 4/8, 시간 초과 1·막힘 1(둘 다 에이전트 역할 — 제품 코드는 레퍼런스 31/31). 원장 레퍼런스 12/14 → 5/14 후퇴는 하네스 버그: 스펙 보강으로 요구 문서가 17.1KB 가 되자 16KB 상한을 넘은 문서를 통째로 빼는 checkpoint 가 리셋 6/6 에서 원문·산출물 대조·Names 줄·`[scope]` 를 기록 없이 잃었고, 빠진 이름이 레퍼런스 수집 오류 3모듈과 1:1. 문서가 실린 셀에서는 이름·시그니처 결함 0. 에이전트 역할: 대본 테스트의 호출 인덱스 세기가 4/4 세션의 늪(실패 메시지에 호출별 역할·툴이 없다), 2회차는 스스로 예외를 던지는 도달 불가 분기 한 줄의 커버리지에 마지막 14.5분. 장치: 빨강 나이가 막힌 셀에서 막힘 판정보다 7분 먼저 발화(앞 판의 구멍 해소), 산출물 대조 migrate-gen 오탐 8→0, Names 줄 20/20 정확, 막힘 판정 오탐 0. 빨라진 5과제 합 120→75분(턴 −39%) | 요구 문서는 크기와 무관하게 전문으로 산출물·이름·scope 를 계산하고 요약 인용만 자른다(잘린 사실 한 줄) · 리셋 요약 마지막 검증에 FAIL 위치 줄(미커버 줄·노드) · 빨강 나이 2회·5분, 커버리지 문구("도달 가능한가부터 — 스스로 예외를 던지는 분기면 지워라") · 대본 헬퍼 `transcript()`(호출마다 역할·제안 툴·쓴 응답·거절) |
| 2026-11-02 | 사이클11 수정 뒤 판(포크 omp, 8셀): 이진 정답 5/8(4차 최고 — 파생 첫 정답, 차량 2연속), 시간 초과 1·막힘 1(둘 다 에이전트 역할), 원장 13/14(5/14 에서 회복 — 요구 문서 전문 읽기, 절단 0회). 원장의 남은 1개는 요청 스키마 max_length 누락인데 그 규칙을 강제하는 열 길이 검사가 사각 둘(다른 모듈에서 import 한 폭 상수, Base 에서 상속한 필드)로 침묵했다. 에이전트 역할: 4차 6/6 세션이 자기 흐름 테스트 빨강에서 끝났고 원인은 매번 단언 밖(거절 본문·제품의 offered)이었다 — `transcript()` 는 1회차가 안 불렀고 2회차는 불렀지만 역할 열이 모든 줄 공통 머리('공통')라 오독해 15분, 거절 본문은 120자 절단. 1회차는 같은 노드 28분 빨강에 빨강 나이 0발화 — `\| head -50` 로 자른 출력·`make -v` 가 "실패 줄 없음"으로 시계를 세 번 지웠다(성공 종료 + passed 조건 재현 시 17.3분 발화, 다른 23셀 추가 발화는 전부 실제 빨강). 같은 1회차가 막힌 호출 하나만 든 턴 38번(9분)을 리셋 두 번 넘어 되풀이(r15 에이전트 툴 23번과 같은 형) — 차단 사유가 툴 결과로만 닿았다. 장치: FAIL 위치 줄 3/3 리셋 직후 그 파일로, 빨강 나이 4발화 오탐 0, 막힘 판정 오탐 0, 턴 속도 동일 | 빨강 나이는 성공 종료 + `N passed`(failed/errors 없음)인 실행만 지운다 · repeat-guard 가 다른 호출 없이 같은 호출을 세 번째 막으면 사용자 역할로 한 번 말한다 · 열 길이 검사가 import 한 폭 상수와 상속 필드를 푼다 · `transcript()` 역할 열은 모든 역할이 공유하는 머리 다음 줄, 거절은 전문 · 대본 모델을 쓴 테스트가 실패하면 보고서에 transcript 절이 자동으로 붙는다 |
| 2026-11-02 | 4차 종합 정리(r17~r20 27셀, 비정답 13셀 분류 + 장치 전수 감사, omp 18.15.0 머지): 비정답 원인 부류 — 열 제약이 요청 스키마에 안 옮겨짐 3(원장 3판 연속, 마지막은 CHECK `monthly_fee >= 0` 대 Base 필드 무제약 — 길이 검사는 숫자 CHECK 를 보지 않아 침묵, 모델은 자기 테스트 기대를 IntegrityError 로 뒤집었다), 가까운 형제의 이중 경로 복사 4(파생 3판), 신호를 약화로 해소 5, 요구 테스트 누락 4, 시간 상한 2, 흐름 테스트 빨강 5(사이클12 뒤 에이전트 역할 19분 정답, n=1). 장치 감사: post 훅은 자동 실행이 전부 꺼져 있고 모델에 닿는 것은 pre 8·확장 5·정적 문서뿐 — 발화 0 장치 3(구조 pre 훅 둘, hashline 헤더 보정), repeat-guard 고지 0회(막은 호출도 오류 결과를 내 차단 수를 지움 — 같은 호출 35연속 차단 7분), `[scope]` 11회 중 10회가 정답 셀도 고친 파일, additive 래퍼 규칙 7/7 오탐(셸 우회), omp 셸 읽기 차단 46회 턴 소모·같은 종류 147건 통과, 규칙 목록 12.9k자 대부분 glob 인데 읽힌 규칙은 과제 문장이 이름 댄 것뿐 | 열 제약 대조가 숫자 CHECK 범위(`>=`·`>`·`<=`·`<`, `IS NULL OR`)를 요청 필드의 ge/gt/le/lt 와 대조(상속 포함) · repeat-guard 는 막은 호출의 결과로 차단 수를 지우지 않는다 · `[scope]` 편집 알림 제거(요약의 산출물 밖 줄은 유지) · additive 래퍼 규칙은 HEAD 에서 감싼 첫 줄과 붙은 래퍼만 · 셸 읽기 차단 끔 · 발화 0 장치 3 비활성 · 하네스 작성용 규칙 7·미사용 스킬 4를 목록에서 뺌 · 내장 TTSR 끔 · 포크 `rules.omitListGlobs`(규칙 목록 이름·설명만) — 첫 요청 10.7k→9.0k 토큰 · RULES.md 의 훅이 집행하는 문장 4개·AGENTS.md 의 작성자 메타 절을 걷어냄(메타는 omp-conventions 로) |
| 2026-11-03 | 4차 정리 뒤 판(ompx 18.15.0, 8셀): 이진 정답 6/8(4차 최고, 앞 판 5/8), 8셀 합 198분(앞 판 210분) — omp 판과 하네스 변경이 섞인 비교다. 에이전트 역할 1회차는 막힘(사고 상한 턴 8회 / 20분, 요약 역할이 빈 응답 — 제품 코드는 레퍼런스 31/31), 2회차는 15.7분 정답. 원장 12/14: 앞 판의 `monthly_fee` 범위는 이번엔 처음부터 `ge=0`(열 제약 대조 발화 0 — 막을 일이 없었다). 남은 둘은 (1) 계약 서비스의 create/update/delete 가 `session.begin()` 없이 저장소를 불러 아무것도 커밋하지 않았고 — 자기 테스트는 트랜잭션을 직접 열어 초록 — 트랜잭션 검사는 둘 곳만 보고 빠진 곳은 보지 않았다, (2) 원장 통과의 `floor=0` 에 '아무것도 쓰지 않음' 이라는 없는 의미를 붙였다(형제 원장은 공용 단계에 넘길 뿐). repeat-guard 고지·additive 래퍼 차단 발화 0 | `transaction-manual/write-without-transaction.yml` — create/update/delete 가 `*repository` 변경을 `session.begin()` 없이 부르면 위반(기준선·레퍼런스 7·r19~r21 셀 산출물 0건, 이 셀만 3건) |
| 2026-11-03 | 채점 기준 대조(“예전엔 7/7 이었다”): r8·r9·r13 의 7/7 은 게이트만 본 판정이었다 — 레퍼런스 테스트 재생은 11-01 부터다. 그 21셀 산출물(syncboard 제외 18셀)에 지금의 레퍼런스 테스트를 다시 돌리면 통과는 r8 1·r9 1·r13 1(+ syncboard)뿐이고, 실패는 쓴 것이 커밋되지 않는 CRUD·두 번째 통과·만료 순서·생성 422 같은 동작 결함과, 그 뒤 스펙이 고정한 이름의 수집 오류가 섞여 있다(스펙은 11-01·11-02 에 이름·시그니처를 +143줄 고정 — 이름 부분은 옛 셀 탓이 아니다). 같은 잣대(이진 정답)로는 r17 1/2 → r18 4/8 → r19 5/8 → r21 6/8 로 오르고 있다. 시간 구조(r21 8셀): 모델 생성이 셀 시간의 ~90%·툴 실행 ~10%, 턴 수가 시간을 정한다 — 한 턴에 툴 둘 이상은 5~20%, `;` 다중 경로 read 0/752 | ompx `read.advertiseMultiPath`(read 설명에 `;` 다중 경로 한 줄 — 기능은 upstream, 설명만 없었다) 켬 · 규칙서 전체 읽기 차단을 `;` 조각마다 판정(이어 붙인 문자열로는 첫 조각만 걸렸다) · config 의 옛 포크 이름 주석을 ompx 로 |
| 2026-11-03 | 5차 정리 뒤 판 1사이클(8셀, 실패 시 조기 종료로 중단): 이진 정답 5/8, 8셀 합 225분 — 앞 판의 두 오답(에이전트 역할 1회차 막힘·원장 12/14)은 둘 다 정답(트랜잭션 누락 규칙 발화 3회), 대신 파생 12/13·차량 12/13·에이전트 역할 2회차 45분 캡. 파생: 수요 조건(`대출 + 예약 > 0`)을 빼 기준 월 행만 있으면 수요로 쳤다. 차량: 정렬을 `ordered` 대신 손으로 짜 기본 순서(정비 중 먼저)를 호출자의 열 앞에 뒀다. 둘 다 게이트 초록 — 그 규칙을 단언한 자기 테스트가 없었고, 앞 판들의 원장 둘(트랜잭션·값의 하한)도 같은 모양이다. 에이전트 역할 2회차는 제품 코드 31/31, 자기 흐름 테스트의 화면 픽스처가 거절된 채 캡. `;` 다중 경로 read 는 설명을 실은 뒤에도 0/869 — 정적 설명은 행동을 바꾸지 못했다 | 마감 게이트: 테스트를 쓴 세션의 첫 깨끗한 마감에 요구 규칙 점검 1회(규칙마다 그것이 빠지면 실패할 단언을 대고, 없으면 더한다 — 프루프 T1~T6) · `check-backend-router-params`: `sort` 를 받는 목록의 저장소가 `ordered` 를 거치지 않거나 `getattr(<Model>, sort)` 로 손수 정렬하면 위반(차량 셀 12개·레퍼런스 7 중 이 셀만) · `read.advertiseMultiPath` 걷어냄(포크 키는 기본 off 로 남는다) |
| 2026-11-03 | 6차 정리 뒤 판: 첫 사이클 8/8(8셀 합 197분, 앞 판 225분 — 요구 규칙 점검이 7셀 중 6셀에서 1회씩 발화), 둘째 사이클은 4셀 정답 뒤 차량 11/13 에서 조기 종료. 차량: `VehicleBase` 의 `grounded`·`inspected_at` 에서 요구서가 고정한 기본값을 빼 `VehicleCreateInternal(plate, note, created_by)` 가 검증 오류 — 점검은 51분 중 45분에 발화했고 모델은 요구서가 아니라 자기 코드·테스트만 다시 읽고 끝냈다. 정렬은 `ordered` 를 썼지만 공용 헬퍼에 `primary=` 를 더해 정비 중 먼저를 호출자의 열 앞에 뒀다 — 요구서의 'grounded vehicles sort first' 를 두 판 연속 '정렬과 무관하게 먼저' 로 읽었다(과제 문장의 모호함) | 요구 규칙 점검이 과제 문구가 이름 붙인 요구서를 짚는다(`Re-read <요구서> now — the document, not your code`, checkpoint 의 `requirementDocFiles` 공유 — 프루프 T7) · 차량 과제 문장: `sort` 가 없을 때의 순서와 `sort` 가 있을 때의 tiebreak 을 갈라 적음(별도 커밋) |
| 2026-11-03 | 7차 정리 뒤 첫 셀(에이전트 역할) 45분 캡 — 공용 `core/exceptions.py` 에 `code=` 를 더하고 없는 오류 코드를 지어냈다(레퍼런스 29/31). 정지 후 종합 재검토(28셀·실패 20셀, 네 관점): 실패 부류 — 스펙 규칙 오구현 + 자기 테스트 미단언 12, 자기 대본 테스트·커버리지 루프 5(전부 에이전트 역할, 4셀은 제품 31/31), 스펙 모호 2(둘 다 지금은 고친 문장), 하네스 처방이 고정 이름 개명 유도 1, 범위 밖 공용 파일 편집 6(부 원인). 시간: 생성 90%, 턴당 고정비 ~3초 × 6373턴 = 41%; 바뀌지 않은 파일 재읽기 1482/3103(경로·구간까지 같은 것 708), red→fix 352, 초록 뒤 꼬리 696턴(한 셀은 개별 검사 69회). 장치: 발화 0 은 대부분 이미 꺼진 것; 백그라운드 이른 검사는 27/28 셀 발화라 비교군이 없어 판정 불가 — 남김; 범위 밖 편집 알림은 예전에 정답 셀 10/11 오발화로 걷어낸 것이라 다시 넣지 않음. 스펙·레퍼런스 감사: 정답 오류 0, 숨은 계약·모호 문장 여럿(원장 STRING 시드·Base 기본값·key_text, syncboard 내비 그룹, agent-tool 라우트 순서) | 요구 규칙 점검: 문서의 표·목록을 행마다, 자기 테스트는 문서가 적은 호출 모양 그대로 · 초록 check-changed 뒤 개별 검사 두 번째에 한 번 안내(프루프 U1~U3) · 죽은 메서드 처방이 '요구가 고정한 이름이면 공개 그대로, 호출자를 배선' 을 먼저 말한다 · 도메인 구조 검사가 괄호 여러 줄 import 를 읽는다 · ompx `read.dedupeUnchanged` 켬(같은 경로·구간·미변경·아직 컨텍스트에 있을 때 한 줄, 압축 뒤 원문) · make 출력은 최소화에서 빼지 않고 꼬리 150줄 필터(`shell-minimizer.toml`) · 과제: 에이전트 역할 캡 3600초, 스펙의 숨은 계약 명시(별도 커밋) |
| 2026-11-04 | 7차 정리 뒤 판: 첫 사이클 8/8(7과제 합 197분 — 앞 판과 같다, 에이전트 역할 1·2회차 56·36분), 둘째 사이클은 에이전트 역할 30분 정답 뒤 원장 13/14 에서 조기 종료. 원장: 계약 서비스의 `create_contract`/`update_contract`/`delete_contract` 가 `session.begin()` 없이 저장소를 불러 아무것도 커밋하지 않았고, 자기 테스트가 같은 세션에서 `session.commit()` 을 손수 불러 가렸다. 쓰기-트랜잭션 누락 규칙은 이미 있었지만 협력자 이름을 `self.<x>_repository` 로만 찾아 `self.repo` 를 놓쳤다. 재읽기 분류(982 read): 처음 42%·같은 파일 다른 구간 35%·압축 뒤 같은 구간 12%·수정 뒤 8%·압축 없이 같은 구간 2%(23건 — `read.dedupeUnchanged` 표지 23회와 일치) — 앞 진단의 '같은 구간 708' 은 대부분 압축 뒤라 정당 | 쓰기-트랜잭션 누락 규칙이 짧은 협력자 이름(`self.repo`)도 저장소로 본다(ast-grep 무효 사례 추가, 실패 셀의 세 쓰기 적중·트리와 레퍼런스 0) |
| 2026-11-04 | 8차 판 첫 셀(에이전트 역할) 막힘 판정 26분(제품 31/31): 자기가 새로 쓴 흐름 테스트(`…summarizes_and_stores`)의 요약자 응답 단언을 라이브러리 소스를 읽으며 쫓았다. 빨강 나이 알림은 압축 직후 닿았고 모델은 그대로 `make check-changed` 를 돌렸지만(따름) 같은 테스트 디버그를 이어 갔다 — 같은 파일의 통과하는 형제 테스트는 판정 2분 전에야 열었다. 라이브러리 소스 읽기 횟수는 에이전트 역할의 정답 셀(≥5회 3/10)과 오답 셀(10/32)에서 차이가 없어 신호가 아니다 | 빨강 나이 알림이 실패 노드가 이 세션이 더한 테스트인지(커밋된 판에 그 파일·함수 정의가 없음) 보고, 그렇다면 대본 디버그를 멈추고 이미 통과하는 가장 가까운 테스트를 복사해 요구가 바꾸는 것만 바꾸라고 먼저 말한다(프루프 E35·E35b·E36) |
| 2026-11-04 | 9차 판 첫 셀(에이전트 역할) 37.5분 게이트 0·레퍼런스 31/31 인데 오답 — 과제가 이름 붙인 `tests/agent/roles/test_report.py` 를 손대지 않았다(누락 산출물 테스트). 전 캠페인 110셀 중 같은 부류 5셀(에이전트 역할 4, 원장 1). 손대지 않은 산출물 목록은 리셋 요약에만 있어 리셋 없이 끝낸 셀은 보지 못했다. 재생: 최근 셀 11개 중 이 셀만 걸리고 나머지 10셀은 0 | 마감 게이트: 첫 깨끗한 마감에 요구서의 산출물 중 작업 트리에서 바뀌지 않은 것이 남았으면 그 목록을 한 번 짚고(요구 규칙 점검 앞), 다음 깨끗한 마감은 점검으로 간다 — git 이 없는 트리는 판정하지 않는다(프루프 V1~V3) |
| 2026-11-04 | 10차 판: 에이전트 역할 38.5분 정답(손대지 않은 산출물 알림 뒤 판), 원장 12/14 에서 조기 종료. 원장: 세션이 고친 `alembic/env.py` 의 import 정렬(I001)을 `make lint` 는 잡는데 `make fix` 는 `app tests` 만 고쳐(alembic 제외) 고칠 경로가 없었다 — 라우터가 `ruff --fix` 를 전부 `make fix` 로 보내므로 손 편집 말고는 출구가 없었고, 모델은 fix·lint 를 번갈아 40여 회(반복 차단 48회) 돌다 런타임 오류·마감 차단 8회로 끝났다. 깨끗한 마감이 한 번도 없어 요구 규칙 점검도 발화하지 않았고, 스키마 Base 의 `active: bool = True`(요구서 고정 기본값)를 빠뜨린 채였다(레퍼런스 CRUD 2개 탈락) | 백엔드 `make fix` 의 lint 자동수정 범위를 lint 와 같게(`app alembic tests`) — 기존 마이그레이션은 lint 초록이라 바뀌지 않는다(실행 확인, 무변경). 포맷은 그대로 `app tests` 만(포맷터는 기존 마이그레이션 4개를 재서식한다) |
| 2026-11-04 | 11차 판 첫 셀(에이전트 역할) 막힘 판정 37분(제품 31/31). '더한 테스트' 빨강 나이 알림이 처음 발화했다 — 모델은 형제를 열었지만 "멈춰라" 를 지우라는 뜻으로 읽고 요구서가 시킨 `test_report.py` 의 서브에이전트 순서 테스트를 통째로 지웠고, 흐름 테스트 빨강(`FAILED` 대 `SUCCEEDED`)은 그대로 남아 막혔다 | '더한 테스트' 문구: 테스트는 남기고(요구가 시킨 것이다) 지우거나 단언을 약하게 하지 말 것, 몸통의 준비·호출 방식만 이웃에서 가져올 것(프루프 E35c) |
| 2026-11-04 | 12차 판 원장 12/14(r46 과 같은 자리 — 스키마 Base 의 `active: bool = True` 누락). 요구 규칙 점검 중 모델은 그 어긋남을 정확히 짚었으나, 고치기 전에 압축이 점검 전 메모(#4)로 요약했고 깨어난 모델은 초록 검사를 보고 그대로 마감했다. 지난 훅로그 재생: 점검 24회 중 16회가 점검 도중 압축됐다 | 점검이 열린 채(다음 마감 전) 압축되면 다음 마감에서 점검을 한 번 다시 내고, 앞선 점검의 발견이 압축으로 사라졌다고 말한다 — 재발행 1회 상한(프루프 T4b–T4d) |
| 2026-11-04 | 12차 판 끝 셀(에이전트 역할 s2) 막힘 판정 55분(제품 31/31, 게이트 커버리지 99.99%). 모델이 `get_active_prompt` 가 이미 던지는 누락을 다시 검사하는 도달 불가 분기를 더했고, 그 한 줄을 덮으려 27분을 썼다 — 첫 문턱 빨강(check-changed) 뒤 부분 실행(`test-cov m=`·단일 pytest) 30여 회는 문턱 문구를 안 내 빨강 나이 셈이 1 에 머물렀고 알림은 두 번째 check-changed 인 막힘 직전에야 나갔다. 같은 범위 read 12연속은 되읽기 알림의 "N calls ago" 가 매번 달라 repeat-guard 가 같은 출력으로 못 봤다 | 커버리지 문턱 빨강은 그 뒤 그것을 못 지운 검증 실행마다 센다(프루프 E28d·E28e). repeat-guard 의 출력 비교가 "N calls ago" 의 N 을 뺀다(R21b) |
| 2026-11-04 | 13차 판 프로브 30분 시간 초과(제품 레퍼런스 3/3). 14분째 초록에서 요구 규칙 점검이 나갔고, 모델은 통과하던 테스트 파일을 통째로 다시 써(write) 임포트·await 를 깨뜨린 뒤 제 테스트 셋업(`created_at` 시드)의 `assert 0 == 1` 을 16분간 쫓다 상한에 닿았다 — 코드는 처음부터 문서대로였다 | 점검 문구: 빠진 단언은 통과한 테스트 곁에 새 함수로 더하고 통과한 파일은 다시 쓰지 않는다. 더한 단언이 빨강이면 코드를 문서와 대조해, 코드가 규칙을 어기면 코드를, 따르면 셋업을 한 번 고치고 그래도 빨강이면 그 단언 하나를 지우고 나머지 초록으로 마감한다 |
| 2026-11-04 | 14차 판 첫 셀(에이전트 역할 s1) 막힘 판정 35분(제품 레퍼런스 31/31). 원래 있던 흐름 테스트 `test_a_report_plans_…` 를 모델이 고쳤는데, 새 하위 에이전트가 더한 모델 호출만큼 대본을 늘리지 못해 `IndexError` 가 났다. 빨강 나이 알림은 일반 문구(요구 문서·실패 전문·diff)라 모델은 18분 동안 하네스·라이브러리 소스를 읽다가 막혔다 — 13차 프로브와 같은 꼴(제품은 맞고 제 테스트를 쫓다 상한) | 빨강 나이: 실패 노드의 출처를 셋으로 본다 — 더한 테스트(이웃에서 다시), 원래 있던 것을 이 세션이 고친 테스트(`git show HEAD:` 의 통과한 몸통에서 다시 출발해 요구가 더한 동작만 — 새 모델 호출마다 대본 한 줄, 기대 목록의 새 이름), 그 밖(일반 문구). 끊어 둔 `[test loop]` 의 "기대를 되돌려라" 는 기대를 바꾸는 과제에서 틀려 쓰지 않는다(프루프 E35d·E35e) |
| 2026-11-04 | 14차 판 파생 재실행 12/13(첫 실행은 13/13 이었으나 다른 클라이언트의 5bit 로 서버 거절 160회 — 무효). 수요 규칙 `loan_count + reservation_count > 0` 을 코드가 거르지 않았다(제 docstring 에는 적었다). 요구 점검 답의 표는 그 규칙을 메인 테스트가 덮는다고 적었지만, 그 테스트의 시드에는 기준 월 0건 행이 없어 규칙을 지워도 통과했다 | 점검 문구: 규칙마다 실패할 단언과 함께 그 규칙만이 가르는 입력(그 규칙 혼자 거르거나 들이는 시드 행, 문턱이면 문턱에 걸친 행, 기본값이면 값을 빼는 호출)을 적게 하고, 그런 입력 없는 테스트 이름은 덮은 것이 아니라고 말한다 |
| 2026-11-05 | 15차 판 원장 13/14(61분, 서버 거절 0). 새 계약 도메인의 `ReadResponse` 에 감사 필드(`created_by`·`updated_by`·`created_at`·`updated_at`)가 없었고 서비스가 그것을 돌려줘 `created.created_by` 를 읽는 호출이 깨졌다. backend-domain.md 의 ReadResponse 행("Base + `id`, audit fields, timestamps")은 있었지만 어떤 검사도 그 행을 보지 않았다 | check-backend-domain: `to_read()` 가 내놓는 클래스(같은 파일 안 기반 사슬 포함)가 감사 필드 넷을 싣는지 본다. 트리·레퍼런스 5과제·지난 셀 보관본 모두 0건, 이 셀만 1건 |
| 2026-11-05 | 16차 판 원장 12/14(69분 정체, 서버 거절 0). 새 오퍼레이션이 PATH 필드 넷(고정 세그먼트 둘·선택 필터 둘)을 시드했지만 `path_template` 에 그 `{wire_path}` 자리가 없었다 — PATH 값은 자기 자리만 치환하므로 행은 한 번도 실리지 않고 필터는 조용히 무시됐다. 기존 검사는 "자리는 있는데 필드가 없다" 한 방향만 봤다. backend-api-http 의 경로 계약에 반대 방향(자리 없는 PATH 필드)을 더하고, 고칠 두 길(템플릿에 자리, 한 세그먼트로 붙는 필터는 `PATH_QUERY`)을 말한다. 오탐 대조: 트리·레퍼런스 7과제 0건, 지난 원장 보관본 8개 중 4개 적중(전부 템플릿에 리터럴을 박아 넣거나 필터를 버린 죽은 행). |
| 2026-11-05 | 17차 판 agent-role s2 TIMEOUT(60분, 레퍼런스 31/31, 서버 거절 0). 첫 초록 23.5분 → 산출물 확인 17분 → 요구 점검 41분에 시작, 50.5분에 압축이 끊고, 다시 낸 점검이 "Do it once more" 로 처음부터 규칙을 훑다 상한에 닿았다. 끊기기 전에 더한 단언은 디스크에 남아 있었다. 점검이 열린 동안 쓴 테스트 파일을 기억해 두고, 다시 낼 때 그 파일을 먼저 읽어 덮인 규칙을 빼고 남은 규칙만 보게 한다(쓴 파일이 없으면 옛 문구). 프루프 T4e. |
| 2026-11-05 | 18차 판 agent-role s1 TIMEOUT(60분, 레퍼런스 31/31, 서버 거절 0). 점검 시작 2분 뒤 압축이 끼었지만 모델은 압축 뒤에도 점검을 이어 단언 셋을 더하고 52.7분에 초록으로 마감했다 — 그런데 "압축이 점검을 끊었다"만 보고 점검 전체를 다시 냈고, 처음부터 훑다 상한에 닿았다. 직전 행의 파일 목록도 압축에서 수집을 멈춰 옛 문구가 나갔다. 다시 내는 조건을 원래 실측(압축 뒤 아무것도 고치지 않고 마감)으로 좁힌다: 압축 뒤 테스트를 하나라도 쓰고 마감하면 다시 내지 않고, 쓰지 않았으면 압축 전에 쓴 테스트 파일을 이름으로 넘긴다. 프루프 T4f. |
| 2026-11-05 | 19차 판 vehicle TIMEOUT(75분, 레퍼런스 13/13, 서버 거절 0, 첫 초록 56분). 36~40분에 같은 bash(같은 2.8k 스크립트)를 19번 연달아 돌렸는데 repeat-guard 가 한 번도 막지 않았다 — 출력의 SQLAlchemy 로그 시각이 `20:59:29,221` 처럼 쉼표 밀리초라 시각 정규화가 `,221` 을 남겨 매번 다른 출력으로 보였다. 정규화가 `[.,]` 밀리초를 모두 걷는다. 실제 출력 19개가 하나로 접히는 것을 대조했다. 프루프 R21c(수정 전 FAIL). |
| 2026-11-05 | 20차 판 agent-role TIMEOUT(60분, 레퍼런스 31/31, 서버 거절 0, 첫 초록 32.5분). 빨강 나이 알림("라이브러리에 맞춰 디버그하지 말고 통과하는 이웃 테스트에서 다시 출발")이 31.8분에 나간 바로 뒤 33~42분을 deepagents·langgraph 설치 소스를 읽으며 자기 테스트를 내부 구조에 맞췄고, 그 테스트를 다시 쓰다 상한에 닿았다. 셀 50개 대조: 설치 소스 호출은 에이전트 역할에서만 나오고 시간 초과 둘이 16·28번, 가장 빠른 셋이 0번. 알림이 행동보다 한 번 앞서 와서 묻혔다 — early-checks 가 이 세션이 더하거나 고친 테스트의 빨강을 말한 뒤 그 빨강이 남은 채 `site-packages/`·`node_modules/` 를 건드리면 그 결과에 한 번 되짚는다(테스트마다 한 번, 초록이면 조용). 프루프 E37~E37d. |
| 2026-11-06 | 21차 판 derived 정체 종료(27분, 레퍼런스 1/13). 새 파생 모델이 `isbn` 에 `index=True` 와 `__table_args__` 의 `Index("ix_<table>_isbn")` 를 같이 두어 `create_all` 이 "index ... already exists" 로 실패했고, 그 테이블을 쓰는 테스트가 셋업에서 전부 깨졌다. 오류가 픽스처에서 나서 모델은 원인을 `drop_all` 로 보고 남은 280턴을 테스트 파일 재독으로 썼다. check-backend-table-design 이 한 컬럼을 두 번 인덱싱하는 선언(컬럼 `index=True` + 그 컬럼 하나를 덮는 `Index`)을 정적으로 짚는다 — 셀 산출 모델에서 발화, 현 트리 0건. |
| 2026-11-06 | 22차 판 ledger 오답(58분, 레퍼런스 14/14, 게이트 0). 서비스 테스트를 `test_fleet_parking_contract_service.py` 로 지어 `services/fleet/parking_contract.py` 의 자리(`test_parking_contract.py`)가 비었다. 미러 요구는 라우터가 선 뒤에만 owed 라 라우터 없는 원장 도메인에선 아무 검사도 이름을 보지 않았다. check-backend-tests 가 repositories/services 테스트 파일 이름이 그 폴더의 모듈(`test_<module>.py`, 분할은 `test_<module>_<aspect>.py`)을 가리키는지 라우터와 무관하게 본다 — 셀 산출에서 발화, 현 트리·레퍼런스 7과제 0건. |
| 2026-11-06 | 23차 판 ledger 오답(53분, 레퍼런스 13/14). 포털 정수 타입 `CityMobilityPortalCount` 의 검증기가 문자열 필드용 `_text` 의 첫 줄(`if not isinstance(value, str): return None`)을 그대로 옮겨, API 클라이언트가 보낸 `7` 을 None 으로 바꿨다. 형제 `_updated_at` 은 문자열이 아닌 값을 필드에 넘기는데 그 본보기를 따르지 않았다. check-backend-ledger 가 `schemas/<provider>.py` 의 비문자열 `Annotated` 타입 검증기가 문자열 아닌 값을 None 으로 버리는 형태를 짚는다 — 셀 산출에서 발화, 현 트리·레퍼런스 0건. |
| 2026-11-06 | 24차 판 ledger 오답(52분, 레퍼런스 13/14). 읽기 응답 `FleetParkingContractReadResponse` 에 감사 필드가 없어 `created.created_by` 가 깨졌다 — 바로 이것을 보는 검사(to_read 가 내놓는 클래스의 감사 필드)가 있었지만 대상을 `return X.model_validate(` 로만 찾았고, 셀은 `to_read` 를 생성자 `X(id=..., ...)` 로 지어 검사 밖에 있었다. 대상 탐지가 생성자도 읽는다 — 셀 산출에서 발화, 현 트리 0건. |
| 2026-11-06 | 종합 재생: 과거 오답 원장 셀 6개(r54·r74·r78·r106·r110·r114)의 산출을 트리 사본에 얹어 현 하네스와 레퍼런스 테스트를 다시 돌렸다. 레퍼런스 실패 원인 8건 중 7건을 지금의 검사가 짚고, 남은 1건(r54)은 만드는 요청이 기본값 있는 열(`active`, `default=True`)을 기본값 없이 요구해 그 값을 뺀 생성이 전부 거부된 것이었다 — check-backend-domain 이 Create 요청의 그런 필드를 짚는다(r54 에서만 발화, 현 트리 0건). 같은 재생에서 23차의 비문자열 검증기 검사가 가드 앞에서 정수를 이미 넘기는 `_count`(r106, 레퍼런스 통과)를 오탐해, 가드 앞의 `return value` 를 보면 넘긴다. |
| 2026-11-06 | 25차 판 agent-tool 정체(30분, 레퍼런스 4/4, 자기 테스트 빨강). ScriptedModel 턴 테스트에서 두 번째 호출의 결과를 `model.seen[2]` 의 첫 `ToolMessage` 로 읽었는데, `seen[i]` 는 그 호출이 받은 대화 전체라 첫 결과는 앞 호출의 ok 였다 — 17분을 라이브러리 내부를 뒤지며 썼다. 실패 보고의 transcript 가 호출마다 그 호출이 답하는 결과(툴 이름·status·오류 코드)를 적고(`answering results: library_get_title error tool_id_unknown`), 도우미 문서가 `seen[i]` 가 누적임을 밝힌다. |
| 2026-11-07 | 요구 규칙 점검 제거. 점검을 받은 셀 67개를 점검이 열린 순간의 트리로 되돌려(git archive + 셀 패치, 점검 뒤 편집 역적용) 레퍼런스를 다시 돌렸다: 점검 시작 때 이미 정답 60개, 점검이 오답을 정답으로 바꾼 셀 1개(r82 ledger `active: bool` 기본값 누락 — 지금은 check-backend-domain 의 Create 기본값 검사가 정적으로 잡는다), 점검 중 상한·빨강으로 정답을 잃은 셀 4개(r74·r86 agent-role, r90 vehicle, r62 probe), 점검이 쓴 시간 579/2572분(23%, 중위 ledger 13.5분·agent-role 7.4분). 초록 마감 뒤 이어가기와 압축 재개(AUDIT-CUT/REOPEN)를 걷어내고 산출물 확인만 남긴다. |
| 2026-11-07 | 점검 제거 첫 판 ledger 오답(44분, 레퍼런스 13/14). 서비스가 `*UpdateInternal` 을 요청 필드를 하나씩 옮겨 적어(`active=request.active` …) 만들어, `active` 만 보낸 수정이 나머지 열을 None 으로 "설정됨"으로 넘겼고 레포지터리의 `exclude_unset` 적용이 NOT NULL 열을 지웠다. 기존 서비스는 모두 `**data.model_dump(exclude_unset=True)` 로 넘긴다. check-backend-domain 이 수정 요청 매개변수의 속성을 `*UpdateInternal(...)` 인자로 옮겨 적는 호출을 짚는다 — 보관 셀 128개 중 발화 3(r46·r90·r130 ledger, 모두 같은 결함, r90 은 당시 레퍼런스가 단언하지 않아 통과), 현 트리 0건. |
| 2026-11-07 | r130 8셀 전부 정답(합 172분). r131 ledger 오답(59분, 레퍼런스 11/14): 폴더 도메인 레포지터리가 `get/update/delete(self, id: str)` 로 받아 안에서 `uuid.UUID(id)` 로 바꿔, `created.id`(UUID)를 넘긴 레퍼런스 호출 셋이 `'UUID' object has no attribute 'replace'` 로 깨졌다. `<name>_id: UUID`·`exclude_unset` 검사는 평면 도메인만 보고 `repositories/<domain>/<leaf>.py` 를 건너뛰었다(r130 의 필드 복사 결함도 그래서 샜다). check-backend-domain 이 모든 레포지터리의 `get`/`update`/`delete` 가 `id`·`*_id` 키를 `str`/`int` 로 받는 것을 짚는다 — 자연 키(`isbn: str`)와 행을 받는 메서드는 제외, 보관 셀 105개 중 발화 1(r131), 현 트리 0건. |
| 2026-11-07 | r131 ledger 재실행 오답(43.5분, 13/14): 공용 `app/core/ledger.py` 의 `floor=0` 을 "전부 거부"로 뒤집고 그 기존 테스트(`tests/core/test_ledger.py`)의 단언을 `floor=None` 으로 바꿔 게이트를 초록으로 만들었다 — `floor=0` 을 넘기는 레퍼런스가 깨졌다. 보관 셀 전체에서 산출물에 없는 공용 기반(`app/core/*`·`models/base.py`)을 고친 셀 12개 중 10개가 오답(배선 파일 main·dependencies 는 정상 작업이라 제외, 기존 테스트 단언 변경은 derived 의 정상 수정 19건과 섞여 신호가 못 됐다). 새 게이트 대신 마감 1회 산출물 확인에 합쳐, 산출물이 아닌 이미 있던 공용 기반 파일이 바뀌었으면 이름을 대고 요구서가 묻지 않은 변경을 되돌리고 제 코드를 그 동작에 맞추라고 한 번 짚는다. |
| 2026-11-07 | r131 ledger 세 번째 판 오답(46.8분, 13/14): 읽기 응답이 `created_at: str`·`updated_at: str` 인데 `to_read` 는 `model_validate(row)` 라 행을 읽는 레퍼런스 호출이 ValidationError 로 깨졌다. 자기 테스트는 응답을 문자열로 직접 지어 초록이었다. check-backend-domain 이 행을 검증하는 읽기 응답에서 같은 이름 열(믹스인 열 포함)이 `Mapped[datetime/UUID/int/bool…]` 인데 필드가 `str` 인 것을 짚는다 — `.isoformat()` 으로 옮겨 짓는 `to_read` 는 제외, 보관 셀 107개 중 발화 5(전부 같은 결함, r58 은 레퍼런스가 그 읽기를 거치지 않아 통과), 현 트리 0건. |
| 2026-11-07 | r131 ledger 네 번째 판 오답(42.7분, 12/14), 두 결함. ① 요청은 `active: bool = True` 인데 레포지터리가 받는 `CreateInternal` 이 따로 `active: bool` 을 선언해 `active` 없이 레포지터리를 부르는 레퍼런스가 깨졌다 — check-backend-domain 의 Create 기본값 검사가 CreateRequest 가 있는 파일의 CreateInternal 도 본다(요청 없는 내부 전용 테이블은 제외, 새 발화 2: r131·r27 vehicle 둘 다 레포지터리 레퍼런스 실패). ② 포털 방언의 `_text` 가 비문자열을 `str(value)` 로 받아 `1234` 를 `'1234'` 로 읽었다(형제 방언은 None) — check-backend-ledger 의 와이어 타입 검사가 비문자열 필드에 더해 그 짝(문자열 필드가 비문자열을 str() 로 바꿈)을 같은 루프에서 짚는다, 보관 ledger 셀 발화 1(r131). 두 검사 모두 현 트리 0건. |
| 2026-11-08 | r131 ledger 다섯 번째 판 오답(57.5분, 13/14): 세 번째 판과 같은 결함이 예외 틈으로 지나갔다 — 응답이 `created_at: str` 이고 `to_read` 가 필드마다 `.isoformat()` 으로 옮겨 지어서, 응답을 다시 `to_read` 하는 레퍼런스 호출이 str 에서 깨졌다. check-backend-domain 의 읽기 타입 검사에서 `model_validate` 전제를 걷어냈다(기준선 `to_read` 는 전부 `model_validate` 한 줄). 보관 셀 발화 5→13: 판정이 있는 9셀 중 오답 7·정답 2(r34·r58 — `.isoformat()` 판으로 통과, 형제 규약과는 어긋남), 현 트리 0건. |
| 2026-11-08 | r131 ledger 여섯 번째 판은 레퍼런스 14/14 인데 게이트가 기준선 테스트 `test_a_paced_provider_waits_between_calls` 에서 빨강(간격 0.0393 < 0.04, 5회차에도 같은 줄이 섞여 있었다). 셀은 `core/integration.py` 를 건드리지 않았다 — 기준선에서 xdist+coverage 로 `tests/core` 를 돌리면 6회 중 5회 재현됐다. `_pace` 가 대기 끝에서 시계를 찍어, 대기와 전송 사이의 작업이 첫 호출에서 더 길면 두 전송이 간격 아래로 붙었다. 시계를 이전 전송이 돌아온 때(실패 포함 `finally`)로 옮겨 호스트 쪽 간격을 보장했다 — 같은 조건 6/6 초록. |
| 2026-11-08 | r131 ledger 일곱 번째 판 정답(68.3분, 14/14). 이어 r131 derived 오답(22.5분, 12/13): `HOLDING_COLUMNS = ("copy_count",)` 를 스캔만 하고 합하지 않아 "행은 있어도 사본이 0/NULL 뿐인 판" 을 소장 있음으로 쳤다(명세에 그 경우가 적혀 있고, 자기 docstring 도 그렇게 말하지만 테스트는 그 경우를 짓지 않았다). check-backend-ledger 의 파생 계약이 `scan_table` 로 가져온 열이 행에서 한 번도 읽히지 않으면(`row["x"]`/`.get("x")`) 짚는다 — 열 묶음을 이름으로 따로 쓰는(복사 루프) 경우는 동적 읽기로 제외. 보관 derived 52셀 중 발화 3(r131 이 셀, r17·r7 은 읽지 않는 `available_count` — 정답 셀 0), 기준선 0건. |
| 2026-11-08 | r131: derived 재실행 정답(21.4분), vehicle·agent-tool·probe·syncboard 정답. agent-role s2 오답(32.0분, 레퍼런스 31/31) — 자기가 더한 러너 흐름 테스트가 요약 담당의 결과를 `model.seen[4]` 에서 찾다 막혀(그 결과는 7번 호출에 온다) 막힘 판정으로 끝났다. 빨강 나이 알림("가장 가까운 기존 테스트를 열어라")을 받고도 형제를 열지 않고 디버그 출력을 넣었다. 보관 기록: 막힘 판정 13셀 중 레퍼런스 전부 통과 9, 그중 8이 agent-role 의 자기 흐름 테스트. early-checks 의 알림이 더한 테스트에 대해 같은 파일의 커밋된 판에서 이름 낱말이 가장 많이 겹치는 기존 테스트를 `이름 (경로:줄)` 로 짚는다(이 셀은 `test_a_report_plans_delegates_the_reading_and_stores_its_screen_with_its_data`, 레퍼런스의 같은 시나리오 테스트가 그 형제의 방식으로 통과한다). 프루프 E38a–c. |
| 2026-11-08 | 형제 테스트 지목 뒤 r131 agent-role s2 정답(21.0분), r132 8셀 전부 정답(합 ~184분), r133 agent-role 정답(30.9분). r133 ledger 오답(57.0분, 11/14): 필드 시드 키를 와이어 이름(`pklt_cd`…)으로 짓고 from_record 가 `"parking_lot_code": key_text(record.get("pklt_cd"))` 로 옮겼다 — 시드와 from_record 가 서로 맞아 기존 대조를 통과했지만 정식 키로 레코드를 넘기는 레퍼런스 호출은 키를 못 읽어 전량을 건너뛰고 바닥에 걸렸다. 명세는 "필드 키 = 원장 열" 을 고정하고 형제 원장은 전부 같은 이름이다. check-backend-ledger 가 from_record 가 레코드 키를 다른 열 이름으로 옮기면(직접 또는 `key_text` 변수 경유) 짚는다 — 보관 원장 56셀 중 발화 5(정답 셀 0), 현 트리 0건. |
| 2026-11-08 | r133 ledger 두 번째 판 오답(46.5분, 11/14), 두 결함. ① 계약 표의 `UpdateRequest` 가 `active` 를 빠뜨려 `extra="forbid"` 로 끄는 수정이 422 — check-backend-domain 이 `active` 열이 있는 표의 수정 요청이 `active` 를 받는지 본다(기준선 llm·agent_prompt 가 그렇다, 보관 53셀 중 발화 2 둘 다 오답, `active` 를 받은 정답 셀 15, 현 트리 0건). ② 포털 수치 타입이 `"1,024"` 를 None 으로 읽었다(명세는 1024 로 고정, 자기 docstring 은 "이 포털엔 천 단위 구분이 없다" 고 반대로 적었다) — 형제 방언에 수치 타입이 없어 정적 대조 근거가 없다, 미조치(명세 조항↔자기 테스트 누락 계열로 기록). |
| 2026-11-09 | r130~r133 45셀(8과제 × 4판 + 재실행 13) 시간 구조 재측정. 셀 시간의 ~90% 가 모델 생성·툴 실행 ~10%(r21 과 같다). 생성 1,202분 중 프리필(TTFT 합) 548분(45%)·디코드 654분. 프리필 입력 9.19M 토큰의 출처: read 결과 40%·**직전 턴 자기 출력의 재프리필 27%(189분)**·압축 뒤 재적재 13.5%·edit 결과 4%·테스트 출력 3%. 출력 2.88M 토큰 중 추론 33%. 프리필 속도는 컨텍스트 15k 미만 536 → 60k 이상 220 tok/s, 디코드 85 → 66 tok/s. 자기 출력 재프리필은 서버 쪽 한계다 — oMLX 서버 로그 `storing 60001/60120 tokens (tail terminal)`: 이 모델은 잘라 쓸 수 없는 순환 상태 층이 있어 캐시를 프롬프트 끝 또는 4096 토큰 경계 스냅샷으로만 저장하고 생성이 끝난 자리의 스냅샷은 없다. 요청에 `chat_template_kwargs.preserve_thinking` 을 실어도 적중 토큰은 같았다(3턴 실측, 직전 프롬프트 − 5). 턴 종류별 생성 시간: edit 27%·write 13%·처음 읽기 13%·같은 구간 안 다시 읽기 9%·압축 뒤 다시 읽기 5%·progress_note 4%·todo 2.4%; 포맷만 바꾸는 편집(줄바꿈·import 삭제·정렬)과 lint 실행은 합쳐 ~3.5%. 압축 131회: 이음매 메모(32회, 압축 때 메모 나이 중위 3.4분)가 보류 메모(91회)보다 압축 뒤 조회가 많지 않았다(다음 15콜 중 5.5 대 7.6). **느린 셀은 커버리지 빨강 구간이 길다** — 원장 68~75분 셀 24~34분·파생 53.5분 셀 29분, 빠른 원장(30·44분) 6~7분. 파생 53.5분 셀: 빠진 줄은 `if isbn not in demand: continue` 의 `continue` 하나였고, 수요가 비면 그 위 `if latest_period is None: return` 에서 먼저 끝난다는 것을 못 찾아 25분(생각 예산 소진 15회·루프 알림 4회·리셋 3회)을 썼다. r90~r133 65셀 2,276분 중 **오답으로 끝난 셀이 994분(44%)**, 그중 원장이 635분(정답 7/19) — 가장 자주 깨진 레퍼런스 테스트는 계약 CRUD(`test_parking_contract_service_crud` 6회)로 원인은 매번 달랐다 | `coverageContext`: 빠진 줄에 닿는 길을 붙인다(`reachOf` — 감싼 분기·루프 머리줄 둘과, 같은 함수에서 먼저 빠져나가는 `if …: return/raise/continue/break` 가드 둘; 가드 없는 줄·아무도 안 부르는 함수는 그대로, 프루프 V5·V6). 손대지 않은 것: 압축 문턱·이음매 메모(근거 없음), 게이트의 자동 포맷(이득 ≤3.5%, 판 사이 편차 ±15% 안), 서버 캐시(설정 키 없음) |
| 2026-11-09 | r134 원장 13/14(32분, 게이트 초록): 계약 `ReadResponse` 가 `updated_by: str` 인데 열은 nullable — 갓 만든 행을 `to_read` 가 거절했다(정적 검사 0건). 계약 CRUD 레퍼런스 테스트가 깨진 보관 셀은 이것까지 18개이고 원인은 매번 달랐다. 서비스·리포지토리를 요청이 도는 대로(단계마다 새 세션) 실행하는 왕복 테스트를 보관 셀에 돌려 대조했다(원장 40셀·차량 18셀, 패치가 안 붙는 옛 셀 제외): **정답 28셀 적발 0**, 계약 테스트가 깨진 원장 18셀 중 9셀 적발 — 커밋 누락(r21·r35), 부분 수정의 NOT NULL 위반(r54·r130), `to_read` 예외 3셀(r131 둘·r134), id 를 문자열로 다룬 r131, `*CreateInternal` 을 받지 않는 리포지토리(r17). r21·r35·r134 는 지금의 정적 검사가 못 잡는다. 못 잡은 9셀은 이름 불일치 2·요청 검증 2·기본값 있는 열을 필수로 요구 2·감사 필드 누락 2·수정 요청에 `active` 없음 1 — 이름 둘을 뺀 일곱은 정적 검사가 잡는다. 차량 오답 6셀은 0건(원인이 정렬·라우팅). 열에서 끌어낸 구조 규칙(기본값·폭·타입·감사 필드)까지 넣은 시작품은 13/17 이었지만 11셀이 정적 검사와 겹쳤고, 시간대를 뗀 SQLite 값 비교로 차량 정답 16셀 전부에 오탐을 냈다 — 그래서 실행해야만 보이는 것만 남겼다. 레퍼런스 7과제 전부 통과 | 피험자 트리에 `backend/tests/test_crud_round_trip.py`(별도 커밋): `create_/get_/update_/delete_<명사>` 가족을 가진 서비스와 네 메서드를 가진 리포지토리를 찾아 스키마에서 만든 요청으로 생성 → 새 세션 조회·`to_read` → 목록 → 필드 하나씩 수정(스위치 먼저, 나머지 불변·`updated_by`) → 없는 id → 삭제 뒤 조회를 돈다. 합성 요청을 도메인 검증이 거절하면 이름을 대고 건너뛴다(기준선: 서비스 1·리포지토리 7 통과, 8 건너뜀). 커버리지 바닥에는 세지 않는다(pytest-cov 컨트롤러를 멈춘다 — `no_cover` 마커는 `--no-cov` 에서 죽는다) |
| 2026-11-09 | r134 차량 75분 시간 초과(12/13, 게이트 FAIL 25). 원인 사슬 셋. ① 라우트 경로 `"{vehicle_id}"` 에 앞 슬래시가 없어 프리픽스와 붙은 `/vehicle{vehicle_id}` 가 됐고 `GET /vehicle/<id>` 는 라우팅 404 였다 — 모델은 20→65분을 세션·트랜잭션 쪽에서 찾았다. ② 그 데코레이터 넷이 `responses=` 를 달아 여러 줄이었는데, 하네스의 라우트 판독 아홉 곳이 `@router\.(get|…)\("…"` 를 한 줄 꼴로만 읽었다: 핸들러 넷은 "아무 모듈도 참조하지 않는 함수 — `_` 를 붙여라"(틀린 FAIL, 끝까지 남음), 프런트 호출 넷은 "어느 라우터도 서빙하지 않음"(틀린 FAIL)이었고, `.http` 동기·테스트 경로·응답 타입 검사는 그 라우트를 보지 못해 슬래시 없는 경로를 아무도 짚지 않았다. ③ 디버그 스크립트 출력이 uuid4 와 객체 주소만 달라 repeat-guard 의 같은 출력 비교를 빠져나갔다 — 같은 bash 19회(6·6·7연속), 생성 13분. 고친 것: 라우트 데코레이터를 `backend-layout.ts` 의 `routeHeads()` 하나가 괄호 짝으로 읽고(경로·핸들러·인자·반환형) 열 곳이 그것을 쓴다 — 각자의 정규식 아홉 개를 지웠다. repeat-guard 는 출력 비교에서 uuid·`0x` 주소를 뺀다(맨 숫자는 남긴다). 대조: 같은 보관 셀에 옛 하네스·새 하네스를 돌리면 틀린 FAIL 8줄이 사라지고 가려졌던 진짜 FAIL 3줄(삭제 응답 `None` 을 `OkResponse` 로 읽음 — 레퍼런스 테스트가 깨진 바로 그 자리 — 과 409 절 순서 2)이 나온다. 슬래시를 뺀 경로를 다시 심으면 세 검사가 `GET /vehicle{vehicle_id}` 를 글자 그대로 짚는다. r131~r134 정답 27셀(7과제)은 FAIL 줄 차이 0. 세션 1,349개 중 여러 줄 라우트 데코레이터는 5개, 슬래시 없는 경로는 이 하나였다 — 슬래시 규칙은 새로 넣지 않았다(읽을 수 있게 된 기존 검사가 짚는다). repeat-guard 를 이 세션에 다시 대면 13회(생성 9.1분)를 막는다. 프루프 `http-sections` H4~H6·`repeat-guard` R21d·R21e. 같은 판의 원장 재실행은 14/14(41.2분)였고 왕복 테스트는 빨강 없이 지나갔다. |
| 2026-11-09 | r134 차량 재실행 13/13(27.6분). r134 에이전트 툴 3/4(18.3분, 게이트 초록): 모델이 자기 테스트(`result` 가 객체 하나)에 맞춰 에이전트 읽기 실행기 `agent/reads/executor.py` 의 `read_answer` 가 상세 한 건을 `items` 에서 꺼내 주도록 고쳤다 — 요구서는 `result.items` 라고 적고 `backend/app/agent/reads/` 는 고치지 않는다고 적는다. 마감 알림 "공용 기반을 고쳤다"는 경로 두 곳(`app/core/*`·`models/base.py`)만 꼽아서 발화하지 않았다. 정의를 측정으로 바꿨다: **과제 문구에도 요구서에도 이름이 없는 기존 `app/` 파일의 줄을 고쳐 쓴 것**(줄을 더하기만 한 배선·레지스트리, 새 파일, import·주석 줄, 옮긴 줄은 아니다). r60 이후 108셀에 실제 함수를 돌리면 5셀이 걸리고 전부 오답이다 — 공용 원장의 `floor` 의미(r106·r131), 감사 믹스인의 열(r110), 연동 클라이언트의 수 읽기(r114), 이번 실행기(r134); 합쳐 223분. 정답 73셀과 레퍼런스 7개는 0건. 경로로 꼽던 판은 같은 108셀에서 오답 4·정답 1(줄만 더한 r83)을 짚고 r134 를 놓쳤다. 프런트(`src/`)는 같은 정의로 정답 1셀만 걸려 넣지 않았다. 알림 문구는 "요청도 요구서도 이름 붙이지 않은 기존 코드를 고쳐 썼다 — 되돌리고 자기 코드·자기 테스트를 있는 동작에 맞춰라"로 바꿨다. 프루프 `discipline` V4·V4b·V5. |
| 2026-11-09 | r134 는 재실행 포함 전 과제 정답으로 끝났다(에이전트 툴 재실행 12.7분). r135 원장 81.6분 9/14(게이트 초록). 모델은 열을 요구서대로 `parking_lot_code`… 로 지어 놓고, 필드 시드만 `("PKLT_CD", "/PKLT_CD", …)` — 큰따옴표에 와이어 이름 키 — 로 썼다. 하네스의 시드 행 리더 넷이 `\(\s*'([a-z0-9_]+)'…` 한 꼴만 읽어서 28분 시점 FAIL 8줄이 전부 틀렸다: "seeds no paging keys"(행이 있었다), "answers no RESPONSE rows"(여덟 행이 있었다), "placeholder that no PATH field fills", "sends paging input(s) … seeds none" 다섯. 세션은 검사 정규식을 `node -e` 로 재현하는 데 2.5분을 쓰고, 안내의 예(`'item_code'`, not `'ITEM_CODE'`)대로 키를 소문자로만 바꾼 뒤 "키 = 열" 을 맞추려고 **맞게 써 둔 열 이름을 `pklt_cd`… 로 돌렸다**(마이그레이션 둘 추가) — 요구서가 쓰지 말라고 적은 이름이다. 같은 "no RESPONSE rows" 를 본 40 세션 가운데 17 이 대문자 키, 5 가 큰따옴표였고, 이 문구는 이미 두 번 고쳐 쓴 것이었다(r7·r133). 문구가 아니라 리더를 고쳤다: 행 튜플을 따옴표·대소문자와 무관하게 읽는 `seedTuples` 하나(주석·문자열 속 괄호는 건너뛴다)와 "연산별 최신 필드 시드" 순회 하나(`newestFieldSeeds`)를 `backend-migration-policy.ts` 에 두고 **네 곳이 그것을 쓴다 — 정규식 넷과 같은 순회 넷을 지웠다**. `from_record` 쪽 판독도 키를 쓴 그대로 읽는다. 형식을 요구하던 문구(작은따옴표·소문자)는 뺐다. 와이어 이름 키 판정(`listWireNamedCallerKeys` → `listWireNamedSeedKeys`)은 CALLER 입력 전부와 RESPONSE 행으로 넓혔다 — 규칙서가 이미 "키는 설명에서 온다"고 적고 필터에만 강제하던 것이다; 한 단어 포인터(`isbn`←`/ISBN`)는 판정하지 않는다. 대조 — 28분 시점 복원: 옛 하네스 틀린 FAIL 8줄 → 새 하네스 진짜 FAIL 3줄(`from_record` 가 `"PKLT_CD" -> "parking_lot_code"` 여덟 쌍을 들고 "시드 키를 열 이름으로"라고 말한다). 그 셀의 최종 산출: 옛 0줄 → 새 2줄. 레퍼런스 정답: 차이 0. r131~r135 비-원장 정답 29셀: 차이 0. **r100 이후 원장 정답 7셀 중 6셀에서 가려져 있던 진짜 FAIL 3줄이 드러난다** — 선택 필터를 `('PKLT_KND', 'PKLT_KND', 'PATH', 'CALLER', …)` 로 심어 경로 자리가 없어 전송되지 않고(5셀), 200 블록이 없고, 키가 와이어 이름이다. 레퍼런스 테스트는 필터를 재지 않아 정답으로 채점돼 왔다 — 원장 게이트는 이만큼 엄격해진다(세 줄이 한 번에 나오게 위치 조건을 뺐다). 같은 세 문구를 본 과거 세션은 중앙값 1회 표시로 넘어갔다. 프루프 H7~H13(`http-sections.proof.mjs`). 고친 곳: `hooks/lib/backend-migration-policy.ts`, `hooks/lib/backend-integration-configuration.ts`, `hooks/post/check-backend-ledger.ts`, `rules/backend-integration-configuration.md`. |
| 2026-11-09 | r135 원장 재실행 14/14(59.8분) — 새 시드 판독이 낸 진짜 FAIL 을 모델이 풀고 끝났다. 파생 17.7·차량 30.0·에이전트 툴 16.4·프로브 6.6·동기화 보드 11.3분 정답. r135 에이전트 역할 2회차는 막힘 판정 42분(레퍼런스 31/31, 게이트 초록): 요구서가 시킨 `test_report.py` 테스트(`report_agent` 가 서브에이전트 둘을 순서대로 단다)를 컴파일된 그래프의 `get_subgraphs()` 로 쓰다 10분 빨강, "지우지 말라" 알림 뒤 압축을 넘기며 테스트를 지웠고, 31분 마감에서 "그 파일을 안 바꿨다" 를 받자 deepagents·langgraph 설치 소스와 `python -c` 속성 캐기로 돌아가 10분 뒤 판정에 걸렸다. 되짚는 알림은 이 세션이 더한 테스트가 빨간 동안에만 울리게 묶여 있어 두 번째 구간(빨강 없음)에 조용했고, 문구는 "통과하는 형제를 복사하라" 뿐이었는데 이 단언에는 형제가 없다. 보관 420셀 재생: 설치 소스 읽기·속성 캐기 세 번 이상은 에이전트 역할 102셀 중 47, 나머지 318셀 중 9. 에이전트 역할 최근 13셀은 세 번 미만 3셀이 평균 16분, 이상 10셀이 29분. 같은 13셀의 `test_report.py` 테스트는 한 번도 빌더에 넘긴 인자를 재지 못했다 — 손으로 다시 만든 dict, 소스 문자열 포함 여부(`"subagents=[reader, summarizer_agent]" in source`), 상수 존재. 고친 곳: `extensions/early-checks/early-checks.ts` — 되짚기를 빨강에서 떼어 횟수로 센다(세 번째, 그 뒤 열두 번마다. `node_modules/.vite` 같은 캐시는 세지 않는다). 문구는 대신할 방법 둘을 말한다: 테스트 더블이 제안받은 것을 읽거나, 시험 대상 모듈이 부르는 이름을 `monkeypatch.setattr` 로 감싸 기록한 인자를 단언한다. `advised`·`reminded` 집합은 지웠다. `rules/backend-agent.md` "Adding A Role" 4단계와 `rules/backend-testing.md` "Never Do These" 가 같은 방법을 적는다. 프루프 E37~E37e(기대 변경) |
| 2026-11-10 | r135 에이전트 역할 2회차 재실행 정답(22.7분), r136 은 8셀 전부 첫 판 정답(합 190.8분). 횟수로 세는 라이브러리 내부 알림 뒤 에이전트 역할 4셀: 두 셀이 세 번째 읽기에서 알림을 받고 그 뒤 읽기 0회, `test_report.py` 가 빌더에 넘긴 인자를 기록해 단언한 셀 3/4(앞선 13셀 0). r137 에이전트 역할 막힘 판정(31.0분, 레퍼런스 31/31): 자기 흐름 테스트가 수집 담당의 결과를 요약 담당의 것으로 읽었고, 받은 값은 테스트 자신의 대본 문자열이었다. "받은 값이 이 테스트 파일의 리터럴" 알림을 보관 조언 82건에 재생하니 단언이 잡힌 25건 중 일치 6, 그중 4가 상태 리터럴(`'FAILED'`)이라 실질 2건 — 만들지 않았다. 재실행 정답(22.8분), 원장 정답(60.4분). r137 파생 오답(23.9분, 10/13, 게이트 초록): 수요를 `loan_count + reservation_count == 0` 으로 걸러 놓고 마지막 추림은 `loan_count > 0` 으로 써서 예약만 있는 판이 빠졌다. 보관 파생 62셀에서 남김·버림 레퍼런스 테스트가 깨진 것은 6셀이고 원인은 넷이다 — 수요 0 행을 수요로 침(r22·r70·r133), 판별 최근 달(r18), 0/NULL 사본(r131), 예약만(r137). 6셀 중 5셀은 자기 테스트에 그 조건 하나만 가르는 원장 행이 없었고, r70 은 행을 두고 기대값을 코드 출력에 맞췄다. 그 행의 유무를 검사로 만들면(읽는 수치 열마다 혼자 양수인 행 + 전부 0 인 행) 채점 정답 19셀 중 16셀이 걸려 변별력이 없다 — 검사는 넣지 않았다(초록 마감 뒤 요구 점검은 이미 측정으로 걷어냈다). 고친 곳: `skills/ledger/SKILL.md` 파생 5단계 — "복사할 것을 복사한다" 뿐이던 테스트 문장을, 걸러내는 표는 요구서가 적은 조건마다 그 조건만 버리는 원장 행을 두고 합이 판정하면 항마다 혼자 선 행을 두며 기대 행 수는 요구서에서 읽는다로 고쳐 썼다. |
| 2026-11-10 | r130~r137 재검토. 실패한 시도까지 넣은 판당 총 시간은 평균 334분(r130~r133) → 258분(r134~r137)으로 줄었고, 정답 셀만 더한 시간은 145 → 182분으로 늘었다 — 원장이 예전에 조용히 틀리던 일을 끝까지 한다. 원장 정답 셀의 마감 꼬리(첫 `check-changed` 뒤)는 중앙값 25분이고 그 가운데 커버리지 문턱이 셀당 평균 9분이다. 커버리지 없는 실행(`test-fast`)이 셀당 중앙값 18회, 커버리지 표(`test-cov`)는 1.5회였다. 83셀에서 마감 게이트가 처음 알린 "절반 넘게 덮였지만 빠진 줄이 남은 모듈" 68건(스키마 검증기 한두 줄, 저장소·서비스 한 줄) 가운데 28건은 같은 이름의 테스트 파일(`test_<모듈>.py`)이 중앙값 8.8분 앞서 통째로 통과하고 있었고, 30건은 그 전에 통째로 통과한 실행이 없었다. 고친 곳: `backend/Makefile` — `test-cov` 를 지우고 `test-fast` 하나로 합쳤다. 통과한 실행은 닿지 않은 줄을 낸다: `m=` 모듈, `m=` 이 없으면 이 작업 트리가 바꾼 app 모듈 가운데 `t=` 가 통째로 고른 테스트 파일과 이름이 같은 것(`t=` 도 없으면 바꾼 모듈 전부). 노드·`-k` 로 좁힌 실행과 빨간 실행은 표를 내지 않는다(일부만 돈 실행의 빠진 줄은 뜻이 없다). 실행당 +0.4초(2.8 → 3.2초, 3회). `backend/pyproject.toml` — 병렬 워커의 "No data was collected" 경고를 끈다. `hooks/pre/strict-command-routing.ts`(`--cov` 의 모듈은 `test-fast` 의 `m=` 으로), `hooks/lib/hook-changed-checks.ts`·`extensions/early-checks/early-checks.ts`(안내 명령), `extensions/checkpoint/checkpoint.ts`, `RULES.md`, `rules/backend-makefile.md`. 판정 기준을 먼저 적는다: 원장 여섯 셀에서 커버리지 문턱 꼬리가 셀당 9분에서 6분 아래로 내려가지 않으면 되돌린다. 읽기 툴에 경로 여럿을 받게 하는 안은 다시 만들지 않았다 — 같은 안내가 869턴에서 0회 쓰였던 기록이 있다. |
| 2026-11-10 | r130~r137 원장 오답 11행의 레퍼런스 실패를 세니 서비스 CRUD 테스트 7행·저장소 CRUD 3행·원장 서비스 테스트 3행·방언 2행이었다. 자기 테스트는 초록인데 채점 테스트가 빨강인 원인은 거의 매번 달랐다(요청에 없는 기본값, 읽기 응답에서 빠진 필드, 안 보낸 필드를 비우는 갱신) — 형제 서비스 테스트가 그 세 지점을 단언하지 않아 베낀 테스트도 단언하지 않았다. 형제 서비스 CRUD 테스트 4개(배치 일정·LLM·사용자·컴포넌트)를 한 표준으로 맞췄다: 필수 필드만으로 만들고 기본값을 단언, 새 세션에서 `to_read`/`to_read_list` 로 읽기, 한 필드만 고친 뒤 다른 필드와 `updated_by` 단언. 저장소 형제 2개에 없는 id 갱신이 `None` 인 단언을 더했다(나머지 2개는 이미 있었다). 표준은 규칙 문서에 적었다 — 레퍼런스가 아니라 문서가 출처다. 기대: 원장 오답 행의 서비스 CRUD 레퍼런스 실패 7/11 → 절반 아래. 고친 곳: `backend/tests/services/{batch/test_schedule,test_llm,test_user,test_component}.py`, `backend/tests/repositories/{batch/test_schedule,test_user}.py`, `rules/backend-testing.md`. |
| 2026-11-10 | 같은 구간 원장 19셀의 자기 테스트에서 `LedgerFloorError` 빨강 52회. 39회(10셀)는 빈 패스였다(0행 적재 — 테스트 레코드를 포털 원문 키로 썼거나 `from_record` 가 전부 버림). 메시지는 "under the floor of 50%" 라 바닥 비율을 가리켰고 회복에 0.2~20분, 한 셀은 끝내 못 풀었다. 13회(8셀)는 형제에 없는 '사라진 행' 테스트를 지어 쓰다 난 짧은 패스였다. 빈 패스 거절은 이제 제 뜻을 말한다("an empty pass is refused at any floor: the feed answered no rows, or every record was dropped before the stage"). 원장 형제 테스트 3개가 '포털이 그만 내보낸 행은 빠진다 — 절반 아래 패스는 먼저 거절되고 `floor=0` 이 호출자의 보증' 을 보이고, 규칙 문서가 원장 서비스 테스트의 표준(둘째 패스가 원장, 빠진 행, 키 없는 레코드, 정본 키로 쓴 레코드)을 적는다. 기대: 원장 셀당 바닥 오류 빨강 2.7회 → 1회 미만. 고친 곳: `backend/app/core/exceptions.py`, `backend/tests/core/test_ledger.py`, `backend/tests/services/library/test_ledger_{title,holding,loan_stat}.py`, `rules/backend-testing.md`, `skills/ledger/SKILL.md`. |
| 2026-11-10 | 거절된 호출 전수 점검(r120~r137 89셀): 거절된 호출의 생성 시간은 셀당 1.11분이고 가장 큰 줄기가 수기 리비전 차단이었다 — 54셀 108회 24.1분, 원장은 20셀 전부에서 71회(셀당 3.6회·0.9분, 한 턴에 4~7개를 쓴 턴 7개). 108회 중 105회는 파일명 번호·`revision`·`down_revision` 이 사슬과 맞았고, 67회가 데이터 시드·22회가 CHECK 제약 교체였다 — 둘 다 `migrate-gen` 이 빈 파일을 돌려주는 경우라 통째로 생성한 파일을 버리고 같은 내용을 다시 썼다. 스킬 문서의 "손으로 쓰면 거절된다" 문장은 발생을 줄이지 못했다. 가드는 이제 금지 대신 판정한다: 사슬을 잇고 autogenerate 가 못 쓰는 것만 든 리비전은 통과, 테이블·컬럼·인덱스 호출이 있으면 `migrate-gen` 으로, 번호가 어긋나면 통과할 파일명·`revision`·`down_revision` 을 이름 붙여 거절. 훅은 한 턴의 모든 호출을 실행 전에 받으므로(포크 `agent-loop` 확인) 방금 허용한 번호를 30초 동안 자리로 친다. 기대: 원장 셀당 수기 리비전 거절 3.6회 → 1회 미만. 고친 곳: `hooks/pre/strict-backend-migrations.ts`, `hooks/lib/backend-migration-policy.ts`, `rules/backend-migrations.md`, `rules/omp-hooks.md`, `skills/integration/SKILL.md`, `skills/ledger/SKILL.md`, `extensions/checkpoint/checkpoint.ts`, 프루프 `migration-guard` M7·M7e~M7o. |
| 2026-11-10 | 검토하고 만들지 않은 것 셋. 여러 경로를 받는 읽기 툴: 포크에서 이미 해 봤고 869턴에서 사용 0회. 에이전트 흐름 테스트의 한 번 비교: 실패한 대본 테스트는 이미 호출별 대본(`model.transcript()`)을 통째로 찍는다 — r137 막힘은 정보가 없어서가 아니라 수집 담당의 결과를 요약 담당의 것으로 읽어서였다. 첫 테스트가 늦는 것(원장 중앙값 27.8분): 한 의존 사슬의 파일 36개가 먼저 와야 해서이고, 첫 실행 뒤 형제에 되풀이된 수정은 0에 가깝다 — 병리가 아니다. |
| 2026-11-10 | r138(커버리지 표를 `test-fast` 에 합친 판) 8셀: 원장 3/3 정답(34.2·32.9·58.9분 — r130~r137 은 8/19 정답, 정답 중앙값 56~60분), derived·vehicle·probe·syncboard 정답, agent-tool 막힘으로 중단. 커버리지만 빨간 마감 뒤에 쓴 시간은 원장 셀당 9.0 → 0.9분(n=3, 기준 6분 미만 충족). agent-tool 은 5분에 구현을 끝내고 제 대화 테스트에서 막혔다: 없는 id 턴의 대본에 턴을 닫는 답 응답이 없었고, 대본이 찍은 `(script exhausted -> empty)` 아홉 줄을 '모델이 오류 뒤에 다시 시도한다' 로 읽어 같은 툴 호출 응답 아홉 개를 더 넣은 뒤 하네스 내부를 읽다 끝났다. 바로 위 행의 '정보가 없어서가 아니다' 는 고친다 — 정보는 있었지만 그 줄의 말이 두 판 연속 잘못 읽혔다. r120~r137 에서 대본 소진·답 없음 빨강은 agent-role 21셀 중 6셀·agent-tool 10셀 중 5셀이고, '제 대본 테스트 빨강 뒤 하네스 내부 읽기' 꼴의 막힘이 약 32셀 중 5셀이다. 대본은 이제 소진 뒤 호출을 첫 줄만 남기고 한 줄로 접으며, 그 줄이 뜻(응답이 남지 않아 빈 답을 받았다)과 끝내는 법(실행을 끝내는 응답으로 대본을 닫는다)을 말한다. 기대: 대본 소진 빨강은 다음 실행에서 풀리고, 이 꼴의 막힘 0. 고친 곳: `backend/tests/agent/scripted.py`, `backend/tests/agent/test_scripted.py`. |
| 2026-11-10 | r139(판정 가드·접은 대본·형제 CRUD 테스트 판) 7셀, vehicle 오답으로 중단: agent-tool·agent-role·derived 정답(23.9·19.7·16.2분), 원장 2/3 정답(63.7·32.9분, 오답 58.9분), vehicle 오답(33.9분). 대본 소진 빨강과 그 꼴의 막힘은 에이전트 2셀에서 0(기대대로, n 작음). 수기 리비전 가드의 기대(원장 셀당 거절 1회 미만)는 못 맞췄다 — 셀당 2·3·9회. 시드 거절은 3.9 → 0.3회로 사라졌지만, 시드가 통과하자 테이블 리비전도 손으로 써서 그 거절이 0.6 → 2.3회로 늘었고(모델보다 리비전을 먼저 써서 거절문이 가리킨 `migrate-gen` 도 빈 파일을 돌려준다), 생성된 리비전을 한 칸 뒤로 개명해 빈 번호가 생긴 셀에서는 그 번호를 채우는 시드가 '끝 번호 다음' 만 받던 판정에 일곱 번 거절되고 33분 뒤 셸로 돌아 들어갔다. 리비전 턴 시간은 셀당 평균 7.2 → 6.0분(n=3)이라 되돌리지 않고 두 결함을 고친다: 사슬 가운데 빈 번호는 이을 자리로 받고 거절문도 그 번호를 이름 붙이며, 테이블 거절문은 순서(모델을 쓰고 등록한 뒤 생성)를 말한다. 기대: 번호 거절 0, 원장 셀당 거절 2회 이하. 못 맞추면 판정 가드를 되돌린다. vehicle 오답: 요구 문서가 생성과 수정 둘 다라고 적은 번호판 중복을 생성에서만 막았다 — 형제 user 서비스가 생성에서만 막고 수정은 DB 제약의 일반 409 에 맡기고 있었다(r100 이후 vehicle 12셀 중 이 테스트 오답은 처음). 형제를 고쳤다: 수정도 남이 가진 username·email 을 제 코드로 거절하고 제 값은 통과시키며, 형제 테스트가 둘 다 단언한다. 원장 오답: `to_read_list(items, total) -> <X>ReadList` — 헬퍼가 총계를 받아 봉투를 돌려주고 서비스가 응답 모델을 돌려주는 판. 보관 스키마 53개 중 2개가 이 꼴이고 둘 다 service_crud 오답이었다. 헬퍼 검사는 이름만 보다가 이제 반환 모양(`list[<X>ReadResponse]`)까지 본다. 기대: 이 꼴의 오답 0. 원장 63.7분 셀의 꼬리 24분은 제 테스트의 틀린 기대값(둘째 판에 그대로 보낸 값을 None 으로 단언)을 13분 쫓은 구간이고, 그 사이 공용 `core/ledger.py` 를 고쳤다 되돌렸다 — r130~r139 원장 25셀 중 4셀이 공용 원장 엔진을 고쳤다 되돌렸고 전부 46~68분 셀이다. 이번에는 기록만 한다. 고친 곳: `hooks/lib/backend-migration-policy.ts`, `hooks/lib/backend-domain-structure.ts`, `rules/backend-domain.md`, `backend/app/services/user.py`, `backend/tests/services/test_user.py`, 프루프 `migration-guard` M7i·M7p·M7q. |
| 2026-11-11 | r140(빈 번호 판정·반환 모양 검사·형제 수정 중복 판) 13셀 끝까지: 12셀 정답. vehicle 2/2(25.6·35.1분), probe 7.0분, syncboard 11.3분, agent-tool 12.7분, agent-role 28.6분, derived 19.8분, 원장 5/6(33.1·51.5·34.8·82.1·76.0분, 오답 34.5분, 평균 52.0분). 맞춘 기대: 번호판 수정 중복 오답 0/2, 봉투를 돌려주는 헬퍼 0/6. 못 맞춘 기대: 수기 리비전 판정 가드 — 원장 셀당 거절 4·9·6·1·5·5회(평균 5.0, 기대 2회 이하), 번호 거절이 6셀 중 5셀(기대 0). 시드를 통과시키자 모델이 사슬 전체를 계획해 아직 생성하지 않은 테이블 리비전 뒤 번호까지 시드를 한 턴에 썼고 그 전부가 번호로 거절됐다. 버린 생성은 셀당 0.9 → 1.8분, 리비전 턴은 평균 7.2 → 8.2분. 적어 둔 대로 판정 가드를 되돌린다 — 손으로 만든 새 리비전은 다시 전부 거절이고 `make migrate-gen` 을 가리킨다. 기대: 원장 셀당 거절과 버린 생성이 앞 판 수준(3.6회·0.9분)으로 돌아온다. 원장 오답: 요구 문서가 적은 `"1,024"` → 1024 를 `int()` 로만 읽었다(원장 32셀 중 2셀) — 문서에 글자로 있는 줄이라 기록만 한다. 느린 두 셀(82.1·76.0분)의 뿌리: 82분 셀은 1.2분에 형제 원장 서비스를 읽고 7.6분에 리셋된 뒤 9.7분에 서비스를 형제 없이 손으로 짰다(제 바닥 상수, 전부 지우고 다시 넣기, 공용 단계 객체 없음). 형제를 다시 읽은 것은 33.7분, 형제 모양에 닿은 것은 48.4분이다. r120~r140 원장 32셀에서 서비스 첫 write 를 손으로 짠 6셀은 전부 리셋 뒤 형제를 다시 읽지 않은 경우였고(평균 60.6분, 정답 2/6), 다시 읽고 쓴 26셀은 0건이다(평균 50.5분, 정답 16/26). 과제를 넘어 재면: 리셋 뒤 같은 층을 다시 읽지 않고 쓴 새 파일은 층마다 뒤 이은 수정이 더 많다 — app 원장 5.8회 대 3.5회(53개 대 190개), vehicle 8.5회 대 2.9회, tests 원장 7.6회 대 3.7회. 그런 write 가 있는 셀은 원장 57.0분 대 47.1분, vehicle 47.9분 대 32.6분. derived·probe·agent 과제에는 없다. 인계 메모 확장이 이제 그 write 를 한 번 붙잡는다: 리셋 전에 그 층에서 읽은 파일을 이름 붙여(파일명 앞머리가 겹치는 것부터 셋) 다시 읽고 쓰라고 돌려보내고, 같은 write 를 다시 보내면 통과한다. 층마다 리셋당 한 번, 패키지 색인과 열 줄 미만 파일·이미 있는 파일·세션이 쓴 파일만 읽은 층은 대상이 아니고, 리셋 뒤에도 남는 꼬리 구간의 읽기는 본 것으로 친다. 보관 세션 재생(r120~r140): 붙잡기 원장 셀당 1.44회·vehicle 0.36회·그 밖 0회, 붙잡힌 write 의 생성은 중앙값 14초, 손으로 짠 원장 서비스 6건 중 5건이 형제 원장 서비스를 이름 붙여 붙잡혔다. 요약 끝줄로 재독을 권하는 길은 택하지 않았다 — 같은 자리의 문서 재독 권유가 18회 중 2회만 따랐다. 기대: 리셋 뒤 층을 다시 읽지 않고 쓴 새 app 파일이 원장 셀당 1.7개 → 0.5개 이하, 붙잡힌 뒤 이름 붙인 형제를 읽는 비율 70% 이상, 원장 서비스를 손으로 짠 첫 write 0/6, 붙잡기는 셀당 2회 이하. 못 맞추면 붙잡기를 걷어낸다. 고친 곳: `hooks/pre/strict-backend-migrations.ts`, `hooks/lib/backend-migration-policy.ts`, `rules/backend-migrations.md`, `rules/omp-hooks.md`, `skills/integration/SKILL.md`, `skills/ledger/SKILL.md`, `extensions/checkpoint/checkpoint.ts`, 프루프 `migration-guard` M7·M7e~M7q(기대 변경), `checkpoint` C47~C53. |
| 2026-11-11 | r141(수기 리비전 전부 거절 복원 + 리셋이 지운 형제 붙잡기) 13셀 끝까지: 13셀 전부 정답 — 일곱 과제가 한 판에서 모두 맞은 첫 판이다. 원장 6/6(53.3·42.9·39.8·34.7·40.9·58.7분, 평균 45.1분 — 앞 판 52.0분), vehicle 2/2(26.7·28.0분), probe 6.9분, syncboard 11.9분, agent-tool 13.5분, agent-role 40.0분, derived 26.8분. 13셀 합계 424분(앞 판 452분). 리비전 가드 기대(앞 판 수준 3.6회·0.9분): 원장 셀당 거절 2·0·4·2·6·3회(평균 2.8), 버린 생성 셀당 0.8분(앞 판 5.0회·1.9분), 리비전 턴 평균 7.7분(앞 판 8.2분) — 맞췄다. 붙잡기 기대: 붙잡기는 원장 1·2·2·2·0·1회(평균 1.3, 기대 2회 이하), vehicle 1·0회, 그 밖 과제 0회. 붙잡힌 9건 전부 이름 붙인 형제를 읽고(기대 70% 이상) 중앙값 0.3분 뒤에 다시 썼다. 리셋 뒤 층을 다시 읽지 않고 들어간 새 app 파일은 원장 셀당 0개(기대 0.5개 이하, 이전 1.7개), 원장 서비스를 손으로 짠 첫 write 0/6. 붙잡혔던 파일의 뒤 이은 수정은 4.5회로 같은 판의 다시 읽고 쓴 파일 4.4회와 같다(이전 5.8회 대 3.5회). 네 기대를 모두 맞춰 붙잡기를 둔다. agent-role 40.0분·derived 26.8분은 붙잡기가 0회인 셀이고 이전 범위 안이다(r125~r140 agent-role 14.7~60.0분 중앙값 23.0분, derived 16.2~53.5분 중앙값 21.5분) — 한 셀씩이라 다음 판에서 다시 본다. 붙잡기 한 건에서 이름 붙인 셋에 진짜 형제가 빠졌다: 새 포털 스키마를 쓰는데 리셋 전에 읽은 기존 포털 스키마 대신 원장 스키마 셋이 나왔다(모델이 스스로 찾아 읽었다). 순위가 파일명 앞머리만 봐서다. r120~r141 재생: 붙잡기 60건 중 리셋 전에 읽은 형제가 셋을 넘는 것이 8건, 그중 3건에서 뒤가 같은 형제가 밀렸다(원장 포털 스키마 2건, vehicle 프런트 서비스 파일 1건 — 두 과제). 순위를 확장자를 뗀 파일명의 앞머리나 뒷머리 중 길게 겹치는 쪽으로 바꿨다. 기대: 같은 재생에서 뒤가 같은 형제가 밀리는 붙잡기 3건 → 0건, 붙잡기 횟수는 그대로. 바꾼 뒤 재생: 3건 모두 그 형제가 맨 앞에 나오고 붙잡기는 60건 그대로다. 고친 곳: `extensions/checkpoint/checkpoint.ts`, 프루프 `checkpoint` C54. |
| 2026-11-11 | r142(형제 순위 판, r141 재현) 8셀, agent-role 오답으로 중단: 원장 3/3 정답(42.5·45.6·44.5분, 평균 44.2분 — 앞 판 45.1분), vehicle 23.7분, probe 7.6분, syncboard 16.7분, agent-tool 17.2분 정답, agent-role 은 39.0분에 막힘 판정(상한 턴 14회, 게이트 빨강). 돌지 않은 셀: derived, 원장 3, vehicle 1. 맞춘 기대: 붙잡기는 원장 1·0·1회, 두 건 모두 이름 붙인 형제 하나(같은 뒷머리의 포털 스키마 테스트)를 읽고 다시 썼다 — 뒤가 같은 형제가 밀린 붙잡기 0. 리비전 거절은 원장 4·10·0회(평균 4.7, 앞 판 2.8), 버린 생성 1.0·4.8·0.0분 — 10회 셀은 8.5분에 손으로 쓴 리비전 일곱을 한 턴에 보낸 한 묶음이 7회다. 전부 거절 설계 안의 일이라 두고 본다. agent-role 오답의 뿌리: 제 테스트의 대본에 응답이 하나 더 들어 있었고(레퍼런스 대본은 8턴, 이 셀은 요약 뒤에 응답 하나를 더 적었다), 받은 값이 제 대본의 글자였는데 원인을 프레임워크로 돌렸다 — r137 과 같은 꼴이고 그때 재 본 "받은 값이 제 대본 글자" 알림은 짓지 않기로 한 그대로다. r122~r142 agent-role 25셀 중 오답 5셀(60분 시간 초과 1, 막힘 4)은 전부 제가 쓴 테스트 하나가 9.8~13.8분 빨갛던 셀이다. 빨강 나이 알림은 17.6분에 나갔고 일부만 따랐다. 라이브러리 내부 읽기 알림은 r136 이후 6번 중 5번 뒤 읽기 0회로 따랐고 이 셀만 네 번 받고도 40번 더 읽었다 — r137 은 라이브러리를 읽지 않고도 같은 꼴로 막혔으므로 읽기를 붙잡는 장치는 공통 뿌리에 닿지 않는다. 늪에 대해 근거 있는 일반 장치는 이번에도 없다(기록만). 새로 드러난 구멍: 이 셀은 설치된 패키지(`site-packages` 의 서브에이전트 미들웨어)를 edit 으로 고쳐 출력을 심었다. 실행 환경은 추적되지 않아 러너의 원복도 변경 목록도 이것을 보지 못하고, 편집은 다음 셀의 환경에 남는다(패키지를 다시 설치해 되돌렸고 설치 기록의 해시 대조는 불일치 0). 보관 383세션에서 설치된 트리에 쓴 것은 이 한 건이다. 그것을 막을 유일한 장치인 백엔드 구조 pre 훅은 발화 0 을 이유로 꺼져 있었다. 훅을 다시 켜고 맨 앞에 설치된 의존성 트리(`.venv`·`site-packages`·`node_modules`) 판정을 더했다 — 거절문은 설치된 패키지가 이 프로젝트의 코드가 아님과 고칠 곳, 라이브러리가 받는 인자를 테스트에서 감싸 보는 길을 말한다. 보관 재생(383세션, write·edit 27,774건): 막히는 것 7건 — 이 한 건과 `backend/backend/…` 중복 경로 6건(켜져 있는 배치 가드가 이미 먼저 막던 것)이라 새로 막히는 것은 1건이다. 기대: 설치된 트리에 들어가는 편집 0(환경 오염 0), 그 밖 셀의 거절 횟수 변화 없음. 주석 처리된 코드 검사의 빨강(`# Total = 9`)은 보관 게이트 로그 494개 중 1개라 그대로 둔다. 고친 곳: `hooks/pre/strict-backend-app-structure.ts`, `config.yml`, `rules/backend-domain.md`, `rules/omp-hooks.md`, 프루프 `pre-guards` S7~S10. |
| 2026-11-11 | r143(설치된 의존성 트리 편집 거절 판, r142 가 멈춘 자리부터) 6셀 끝까지: 6셀 전부 정답 — agent-role 21.1분, derived 37.6분, 원장 3/3(56.8·34.0·28.2분), vehicle 40.6분, 합 218.2분. r142 의 앞 일곱 셀과 합치면 13셀 전부 정답에 416.0분(r141 424분), 막혀서 버린 agent-role 39.0분을 넣으면 455.0분이다. 원장 여섯 셀 평균 41.9분(r141 45.1분). 맞춘 기대: 설치된 트리에 들어가는 편집 0, 구조 pre 훅 거절 0(여섯 셀 모두) — 다른 셀에 영향 없음. 판이 끝난 뒤 실행 환경에 바뀐 파일 0. 붙잡기는 원장 1·0·2회, vehicle 2회, 다섯 건 모두 이름 붙인 형제를 읽고 0.2~0.6분 뒤에 다시 썼다. 리비전 거절은 원장 2·5·4회(평균 3.7), 리비전 턴 평균 7.9분. agent-role 은 라이브러리 내부 알림 한 번 뒤 따랐고 상한 턴 0회다 — 늪에 든 판(39.0분)과 들지 않은 판(21.1분)의 차이는 여전히 제 대본을 맞게 썼는지다. 고친 곳 없음(기록만). |
| 2026-11-12 | agent-role 늪의 뿌리를 r122~r143 26셀로 다시 쟀다. 흐름 테스트는 26셀 전부 처음에 빨갛고, 갈리는 것은 빨강 뒤 3분 넘게 다시 돌리지 않는 공백이다: 정답·공백 없음 16셀 평균 23.0분, 정답·공백 있음 5셀 28.7분(공백 3.5분), 오답 5셀 40.8분(공백 7.9분) — 오답 5/5, 정답 5/21 에 공백이 있다. 공백 안에서 오답 셀은 프로브 14.0회·읽기 17.4회, 정답 셀은 3.4회·2.4회. 막힌 곳은 대본 실행이 아니라 그 뒤의 결과 되읽기다: r131 은 13.9분, r137 은 18.5분에 실행이 레퍼런스와 같은 8회 호출로 맞았고 남은 시간을 어느 호출이 어느 결과를 받았는지 찾는 데 썼다(`[task] = handed` 개수 불일치, `KeyError: 'status'`, 수집 담당의 결과를 요약 담당 것으로 읽기). r142 는 제 대본의 문장이 돌아온 것을 알아볼 길이 없었다. r136(라이브러리 내부 알림) 뒤 10셀의 오답 2건은 둘 다 이 꼴이다. 실패 보고의 전사 줄이 결과를 툴 이름과 상태로만 적어서다 — 위임이 둘이면 두 줄 모두 `task ok` 이고, 글로 답한 응답은 `(no tool call)` 이라 누가 어떤 문장을 말했는지 없다. 그래서 모델이 출력문을 심고 출력을 걸러 보며(오답 5/5, 그런 실행에 셀당 5.6분 — 정답 1.0분) 단언 줄과 전사를 스스로 가린다. 앞 행의 "정보가 없어서가 아니다"는 여기서 고친다 — 전사는 있었지만 두 결과를 가르는 글자가 없었다. 같은 부류가 agent-tool 15셀에도 있다: 정답 12셀의 빨강 3.5분 중 2.3분이 결과 모양 추측(`KeyError: 'title'`·`'isbn'`·`'holdings'`), 느린 정답 두 셀(9.5·6.0분)은 전부 이것. 대본 테스트가 없는 다섯 과제에는 없다. 빨강 나이 알림은 오답 5셀 모두에서 한 번 나갔고 구하지 못했다(가리키는 형제의 개수 맞춤 풀기가 위임이 하나 늘면 깨지는 그 읽기다). 전사 줄을 고쳤다(더하지 않고 기존 줄의 내용): 결과마다 ref 와 `result` 의 키·값 머리를 싣고(`task ok {results: [1 item], note: 'r1: 서지 1건'}`, `query_entity ok r1 {total: 1, …}`), 글로 답한 응답은 그 글의 머리를 싣는다(`says 'r1: 서지 1건'`). 레퍼런스·명세·채점은 그대로. 기대: agent-role 에서 3분 넘는 빨강 공백이 있는 셀 10/26(38%) → 다음 판들에서 25% 이하, agent-role 오답 5/26 → 줄어듦, agent-tool 정답 셀의 결과 되읽기 빨강 2.3분 → 1분 안팎, 출력문을 심어 상태를 찍는 프로브 정답 셀 평균 9.3회 → 줄어듦. 못 맞추면 되돌리고 형제의 읽기 관용구(그 호출이 답한 결과만 읽기)로 간다. 고친 곳: `backend/tests/agent/scripted.py`(`_call_line`·`_result_label`), `tests/agent/test_scripted.py`. |
| 2026-11-12 | r144(대본 전사 줄 판, 에이전트 두 과제만 5셀) 끝까지: 5셀 전부 정답. agent-role 20.4·24.1·10.2분(평균 18.3분 — r122~r143 26셀 평균 27.5분, 그중 정답 21셀 24.4분), agent-tool 24.5·12.8분(평균 18.6분 — 이전 15셀 16.0분, 정답 12셀 14.3분). 기대 대조. 출력문·`python -c` 로 대본 상태를 찍는 프로브: agent-role 정답 셀 평균 9.3회 → 1.0회, 출력문 심기 0, 긴 공백 안의 프로브 0회(이전 정답 3.4·오답 14.0회) — 맞췄다. 실패 줄이 가려진 실행에 쓴 시간: agent-role 셀당 1.0분 → 0.1분. agent-tool 정답 셀의 결과 되읽기 빨강 2.3분 → 0.6분 — 맞췄다(2셀). agent-role 오답 0/3. 3분 넘는 빨강 공백이 있는 셀은 1/3 — 세 셀로는 25% 기준을 가를 수 없다. 그 한 셀(20.4분)은 3.8분 공백 뒤 형제의 개수 맞춤 풀기를 두 번 틀리고(`expected 4, got 3`, `expected 1, got 3`) 2.1분 만에 풀었다 — 전사가 두 위임을 note 로 갈라 보여 주므로 프레임워크를 의심하지 않았다. agent-role 의 결과 되읽기 빨강은 셀당 2.3분으로 줄지 않았다(그 한 셀이 6.9분, 이전 정답 1.2분) — 남은 것은 형제의 읽기 관용구 쪽이다. 다시 나오면 형제가 그 호출이 답한 결과만 읽게 바꾼다. agent-tool 24.5분 셀의 빨강 8.8분은 되읽기가 아니라 제 툴의 응답 모양(목록 응답에 `holdings` 를 기대, 스키마 객체를 첨자로 읽기)이다. 내 결함 하나: 고친 `test_scripted.py` 의 단언 한 줄이 포매터 기준으로 접혀 있지 않아 세 셀의 포매터가 그 줄을 고쳤다(레퍼런스 밖 파일 1개로 잡힘, 정답 판정과 무관) — 포매터에 맞춰 고쳤다. 판정: 전사 줄을 둔다. 표본이 작아 긴 공백 비율과 오답률은 다음 전체 판들에서 다시 본다. 고친 곳: `backend/tests/agent/test_scripted.py`(포맷만). |
| 2026-11-16 | r145(대본 전사 줄 판 재현, 에이전트 두 과제만 7셀) 끝까지: 7셀 전부 정답. agent-role 26.2·26.9·33.5·25.5·20.2분, agent-tool 17.7·14.1분. r144 와 합쳐 12셀 전부 정답이고 기대 넷을 대조한다(같은 스크립트로 앞뒤를 다시 쟀다 — 프로브 정의가 넓어져 앞 행의 9.3회는 11.6회로 읽는다). agent-role 8셀: 오답 5/26 → 0/8(이전 오답률 그대로라면 여덟 번 연속 정답은 다섯 번에 한 번꼴이라 확정은 아니다), 3분 넘는 빨강 공백이 있는 셀 10/26 → 2/8(기준 25% 에 걸침), 상태 찍기 프로브 정답 셀 평균 11.6회 → 5.1회(한 셀이 23회, 나머지 일곱은 평균 2.6회), 출력문 심기 0.3회 → 0.1회, 라이브러리 내부 읽기 전체 1.6회 → 0.6회. agent-tool 4셀: 결과 되읽기 빨강 정답 셀 2.1분 → 0.1분, 프로브 2.3회 → 0회. 시간: agent-role 평균 27.5분 → 23.4분 — 이전 정답 21셀이 24.4분이므로 줄어든 것은 오답이 없어서이고 정답 셀이 빨라진 것은 아니다(빨강 7.7분 → 7.9분). agent-tool 은 16.0분 → 17.3분으로 줄지 않았다(이전 정답 12셀 14.3분; 24.5분 한 셀은 제 툴의 응답 모양에 8.8분). 남은 되읽기를 줄 단위로 갈랐다. 형제의 개수 맞춤 풀기(`[plan, task] = handed` 꼴)는 3/8 셀, 합 5.2분(셀당 0.65분)이고 세 셀 모두 프레임워크를 의심하지 않고 0.5~2.6분에 풀었다 — 전사가 두 위임을 note 로 갈라 보여 준 그대로다. 결과 키 추측(`KeyError: 'note'`·`'status'`·`'offered'`·`'toolkit'`)은 3셀, 합 2.5분. 앞 행에서 되읽기로 센 `expected 3, got 0` 은 되읽기가 아니다 — 모델 자리에 `MagicMock` 을 넣어 구성 테스트를 짠 것이고(`spec.partition(":")`), r145 의 3/5 셀, 합 4.5분이다. 그 꼴을 r122~r145 전 과제 156셀로 쟀다: 테스트에 Mock 을 새로 넣는 셀은 agent-role 12/34 와 vehicle 18/18(기준선 관례, 빨강 0)뿐이고, agent-role 에서 Mock 탓 빨강은 쓰는 셀당 1.3분(전체 셀당 0.5분)이다 — 한 과제의 일이고 작다. 가장 느린 셀(33.5분)의 공백 11.9분은 셋이다: 그 Mock 구성 테스트 3.0분, 출력을 `| head -5` 로 잘라 실패 줄을 못 본 3.2분, `ToolMessage` 에 없는 속성(`m.tool`)을 짐작하고 프로브 10회로 대본을 흉내 낸 5.7분. 판정: 전사 줄을 둔다. 형제의 읽기 관용구는 바꾸지 않는다 — 앞 행은 다시 나오면 바꾼다고 적었지만, 다시 재 보니 남은 몫이 셀당 0.65분(그 과제의 3% 미만)이고 늪으로 이어지지 않으며, 기준선과 레퍼런스를 다시 캡처해도 이 크기는 판 사이 흩어짐(20.2~33.5분)에 묻혀 잴 수 없다. Mock 구성 테스트와 잘린 출력도 다른 과제에 근거가 없어 기록만 한다. 고친 곳 없음(기록만). |
| 2026-12-02 | r146(서빙 0.8.4 로 올린 뒤 같은 13셀) 끝까지: 정답 10/13, 390.0분(r142+r143 416.0분). 원장 6셀 평균 42.1분(41.9분)으로 큰 과제 시간은 그대로다. 오답 3건은 서로 다른 드문 사건이다 — agent-role 정체(화면 거절 한 줄을 9분 동안 다섯 번), derived 필수 테스트 파일 누락(마감 붙잡기에 "바꿀 것 없다"로 답함, 21회 발화 중 1회), 원장 무효(요청 파일 검사를 피험자가 고침, 169셀 중 1셀). 고친 곳 없음(기록만). |
| 2026-12-02 | 오답 둘의 뿌리가 한 꼴이다: 검사가 입력 일부를 말없이 버리고 "없다"고만 말한다. 요청 파일 검사는 본문 키를 소문자로만 읽어 와이어 이름으로 보낸 입력을 못 봤다 — r133~r146 원장 49셀 중 34셀이 "no success-path block" 을 받았고, 와이어 이름으로 보낸 12셀은 전부 같은 위반을 다시 받았다(첫 위반~마지막 위반 평균 18분, 나머지 22셀 2분). 화면 검증기는 자식을 못 담는 요소의 `children` 을 말없이 지운 뒤 "root 아래 요소의 children 에 넣으라"고 했다 — 그 카탈로그에는 자식을 담는 요소가 없어 따를 수 없는 처방이다(agent-role 35셀 중 3셀, 그중 2셀 정체). 고친 것: 요청 파일 검사는 키를 대소문자 가리지 않고 읽고, 빠진 입력마다 파일이 실제로 보낸 것을 붙인다(와이어 이름으로 / 200 이 아닌 블록에서 / 다른 필터와 함께 / 어디에도 없음). 화면 검증기는 자식을 못 담는 부모를 짚고 담을 수 있는 종류를 말하거나, 카탈로그에 없으면 요소 하나만 그릴 수 있다고 말한다. 판정은 두 군데만 달라진다: 대문자 시드 키가 그대로 맞고, 요청 파일 검사가 `inputs` 객체의 제 키만 읽는다(중첩 값·응답 핸들러·다음 블록 주석의 키는 필터가 아니다). 독립 검토가 짚은 경계(와이어 이름으로 보낸 페이징 키, 다른 행의 와이어와 같은 시드 키, 리스트가 아닌 `children`, 이름 붙은 root 아래의 지워진 자식)는 프루프 H23~H27 과 화면 테스트로 고정했다. 실물 스모크 둘(트리 사본, oQ4e-mtp): 와이어 이름 두 개를 쓴 요청 파일은 34초·5턴째에 두 키만 고쳐 초록, 자식을 못 담는 root 아래 두 요소는 28초·3턴째에 요소 하나로 줄여 통과. 둘 다 하네스 수정 0. 기대: 와이어 이름으로 보내 같은 위반을 다시 받는 원장 셀 12/34 → 0, 그 셀들의 위반 구간 18분 → 3분 이하, 피험자의 검사 수정 0, 화면 거절 한 줄의 반복 5회 → 2회 이하. 마감 붙잡기 문구는 그대로 둔다(1/21, 한 번 더 나오면 다시 본다). |
| 2026-12-02 | r147(문구 두 곳을 고친 뒤 원장·agent-role 을 셋씩): 정답 5/6, 정체 0, 피험자의 검사 수정 0. 기대치와 견준 값 — 와이어 이름으로 보내 같은 위반을 다시 받은 원장 셀 0(한 셀이 와이어 이름으로 보냈고 안내를 받은 다음 편집에서 고쳤다), 위반 구간 0·8.2·0분(평균 2.7분, 8.2분 셀은 필터를 다른 키와 함께 보낸 경우이고 문구가 그 키를 짚었다), 화면 거절 줄이 테스트 출력에 나온 횟수 0·2·1(정체 셀 5회). 원장 평균 41.8분(r133~r146 48.2분), agent-role 23.4분(25.8분) — 셋씩이라 편차 범위다. 오답 하나는 다른 원인: 스키마가 포털 방언 타입 없이 쓰여 재전송 행의 공백과 빈 수량을 그대로 받았다(같은 레퍼런스 테스트가 11~12월 원장 81셀 중 6셀에서 빨갰다). 고친 곳 없음(기록만). |
| 2026-12-02 | 같은 꼴(있는 것을 "없다"고 말한다)을 검사 전체에서 훑어 세션 기록으로 확인했다(11-06 이후 170셀). 둘이 실제였다. ① Read 스키마의 `id: uuid.UUID` — 모델 파일이 쓰는 철자 — 가 "missing id: UUID" 를 받았다: 이 문구를 받은 30세션(첫 발화~마지막 발화 합 150분) 가운데 6세션은 그 줄을 가진 채 2~6회 다시 받았다. ② 경로 자리 검사가 "no PATH field fills" 라고 한 이름 가운데 넷 중 셋 넘게는 행이 있었다 — 자리 이름이 키이고 와이어가 다름(71개 이름), 와이어에 중괄호를 붙임(52), 위치가 PATH 가 아님(14), 템플릿이 중괄호를 겹쳐 씀(5). 반대쪽 문구("no placeholder")도 중괄호(31)·키가 자리 이름(19)·와이어가 값 그 자체(16)를 가리지 못했다(두 문구 합 44세션, 162분). 고친 것: `uuid.UUID` 로 적은 id 를 받아들이고, 다른 형이면 적힌 줄을 인용한다. 경로 두 문구는 이름마다 시드가 가진 것을 덧붙인다(판독기 `requestRowsOf`, 문구 `pathPlacementIssues`). 판정이 달라지는 곳은 둘뿐이다: `id: uuid.UUID` 가 통과하고, 작은따옴표 dict 로 쓴 PATH 행이 PATH 필드로 읽힌다. 독립 검토가 짚은 경계(다른 클래스의 id 를 짚는 문구, `owner_id: uuid.UUID` 로 통과, `Annotated[UUID, …]` 를 "UUID 가 아니다"로 단정, 읽지 못한 행을 "없다"로 단정, 키가 맞는 PATH 행보다 다른 행을 먼저 짚음)는 프루프 H28~H44 로 고정했다. 주석 문구(16세션 22분, 중앙값 1회)와 엔드포인트 미실행 문구(11세션 16분)는 바로 고쳐져 그대로 둔다. 기대: 그 줄을 가진 채 id 문구를 다시 받는 세션 6/30 → 0, 경로 두 문구의 세션당 구간 평균 3.7분 → 2분 이하. |
| 2026-12-02 | r148(경로 자리·Read id 문구를 고친 뒤 원장 셋): 정답 2/3, 평균 45.6분(정답 셀 35.0분). 기대치와 견준 값 — 경로 두 문구는 세 셀 모두 1회 발화 뒤 다음 시드 편집에서 풀렸다(구간 0분, 덧붙임 문구가 발화한 두 셀은 1.1분·1.9분 뒤 해소), id 문구를 줄을 가진 채 다시 받은 셀 0. 요청 파일 문구의 기대치(와이어 이름 재발 0)는 한 셀에서 어겼다: 안내를 받고 6.5분 뒤 파일을 통째로 다시 쓰며 같은 와이어 이름을 한 번 더 썼다(두 판 합쳐 와이어 이름으로 보낸 셀 2개 중 재발 1). 오답 하나는 다른 원인: 계약 서비스에 트랜잭션을 넣었다가 제 테스트의 `A transaction is already begun` 3회와 `MissingGreenlet` 뒤에 도로 뺐고 정체로 끝났다(67분). 같은 레퍼런스 테스트가 11~12월 원장 81셀 중 15셀에서 빨갰다 — 원장 오답의 가장 흔한 꼴이라 다음에 따로 잰다. 고친 곳 없음(기록만). |
| 2026-12-02 | 세션 오류 둘을 r122 이후 178셀의 테스트 출력으로 다시 쟀다. 앞 행의 "원장 오답의 가장 흔한 꼴"은 여기서 고친다 — 그 레퍼런스 테스트의 빨강 16건은 원인이 열 가지쯤이고, 트랜잭션 없이 끝난 것은 16건 중 3건(왕복 테스트를 둔 뒤로는 1건)이다. `A transaction is already begun` 은 29셀(정답 24)·79회, 첫 발화~마지막 발화 합 129분(중앙값 1.8분, 5분 이상 7셀)이고 원장 56셀 중 16, vehicle 20셀 중 10, derived 18셀 중 3 에 나왔다. `MissingGreenlet` 은 28셀(정답 22)·81회, 합 136분(중앙값 2.0분, 5분 이상 8셀)이고 80회 중 52회가 `updated_at` 을 짚었다. 둘 중 하나라도 만난 셀은 46개다. 오답도 시간도 가르지 못한다: 원장은 만난 28셀이 정답 20·평균 49.1분, 안 만난 28셀이 정답 20·47.8분이고, vehicle 은 만난 15셀 35.4분(정답 14), 안 만난 5셀 29.3분(정답 4)이다. 잃는 것은 방향이다 — already-begun 뒤의 다음 편집은 서비스 42회, 테스트 36회, 그 밖 8회, 리포지토리 1회였다. 오류 문장이 메서드가 먼저 읽었는지 호출 쪽이 세션을 먼저 썼는지를 말하지 않아서다. 고친 것 둘. ① 실패한 테스트가 실패 줄에 한 문장을 단다(`backend/tests/session_notes.py`, conftest 훅): already-begun 은 트레이스백에서 `begin()` 을 연 메서드를 찾고 그 위에서 기다린 호출을 소스에서 읽어 "N번 줄의 읽기를 블록 안으로"(반드시 지나는 세션 호출), "그 호출이 세션을 썼다면"(분기 안이거나 세션 호출인지 모르는 호출), "호출한 쪽 M번 줄이 먼저 기다렸다", "호출한 쪽도 기다린 것이 없다 — 넘겨준 쪽이 트랜잭션을 열어 둔 채였다", "이 테스트가 한 세션을 나눠 썼다"로 가른다. MissingGreenlet 은 못 읽은 속성 이름으로 가른다 — UPDATE 때 DB 가 다시 쓰는 열(쓰는 리포지토리 메서드에서 대입하거나 `.values()` 에 넣는다), 관계(조회에서 로드), 평범한 열 여럿(행 전체가 만료됐다 — 롤백). ② ast 규칙 `transaction-manual/read-before-transaction`: 메서드가 여는 `session.begin()` 블록 위 같은 깊이에서 세션 읽기나 리포지토리를 기다리는 문장(단독·대입·`if` 조건)이 있으면 짚는다. 기준선 발화 0. `updated_at` 을 정적 규칙으로 잡는 안은 버렸다 — 기준선에 `.values()` 로 쓰는 반례가 있다. 독립 검토가 짚은 것은 전부 "확실하지 않은 것을 단정한다"였다: 일찍 돌아가는 분기 안의 읽기, 블록 안에서만 부르는 중첩 함수, 제 헬퍼가 롤백하는 메서드, 다시 던지는 except 안의 읽기, 빈 세션의 `flush()` 에 규칙이 발화했고, 문장은 지나지 않은 분기의 읽기를 원인으로 짚거나 다른 서비스·`gather`·`async for` 로 읽은 메서드를 "아무것도 하기 전에 열었다"고 했으며, 의존성이 읽고 넘긴 세션을 라우터 탓으로, 감싸 다시 던진 오류의 던진 자리를 `begin()` 줄로 읽었다. 그래서 규칙은 반드시 지나는 문장만 보고(분기 몸통·반복·try·중첩 함수 제외, `rollback`·`commit`·`close` 나 제 메서드 호출이 앞에 있으면 침묵), 문장은 `begin` 줄에서 멈춘 프레임만 믿고, 그 위에 기다린 것이 하나라도 있으면 "먼저 열었다"고 하지 않으며, 오류 사슬을 세션이 던진 곳까지 따라간다. 테스트 17개와 규칙 사례 14개로 고정했다. 문장을 만들다 실패하면 문장 없이 원래 실패만 보고한다. 남겨 둔 것: 세션에 묶이지 않은 리포지토리(기준선에 없다), 오류를 기대한 테스트가 다른 단언에서 실패할 때 붙는 문장. 전달 경로: 문장은 pytest 실패 줄 첫 줄에 붙어 바뀐 파일 검사 요약까지 가고(에이전트 셸은 CI 모드라 줄이 잘리지 않는다), 규칙은 뒤에서 도는 이른 검사와 마감 검사로 간다. 실물 스모크(트리 사본, oQ4e-mtp, 두 메서드에 읽기를 블록 위로 올려 둔 상태에서 "테스트가 실패한다, 고쳐라"): 74초·도구 호출 6회 — 첫 테스트 출력에서 문장을 받고 서비스 파일을 읽은 뒤 두 메서드의 조회를 블록 안으로 옮겼고 테스트 파일은 건드리지 않았다. 미리 적는 기대(원장·vehicle): 오류를 만난 셀의 발화 수 2.7회·2.9회 → 2회 이하, 첫 발화~마지막 발화 중앙값 1.8분·2.0분 → 1분 미만, 5분 이상 구간 29셀 중 7·28셀 중 8 → 0, already-begun 뒤 다음 편집이 테스트로 가는 비율 41% → 25% 미만, vehicle 에서 already-begun 을 만나는 셀 20셀 중 10 → 감소. 평균 시간은 기대에 넣지 않는다 — 만난 셀과 안 만난 셀의 차이가 편차 안이다. |
| 2026-12-02 | r149(세션 오류 문장·규칙 뒤 원장·vehicle, 두 행에서 멈춤): 원장 정답 37.7분, vehicle 오답 26.3분(게이트 0, 레퍼런스 11/13). 오답의 원인: 목록의 자체 순서에 불리언 열을 `.asc()` 로 넘겨 "참인 행 먼저" 요구를 거꾸로 냈고, 제 리포지토리 테스트에 순서 단언이 없어 게이트가 초록이었다. 뒤집힌 기본 순서는 실행되고 개수·포함 단언이 다 맞고 커버리지도 100% 라 다른 검사가 가르지 못한다. 10~12월 보관 셀 가운데 리포지토리를 쓴 153개(원장 81·파생 35·vehicle 37)를 되돌려 보면, 같은 요구로 쓰인 vehicle 목록 37개 중 리포지토리 테스트가 정렬 없는 호출의 순서를 단언한 35개는 방향이 전부 맞았고, 테스트 파일은 있는데 그 단언이 없던 하나가 이 오답이다(나머지 하나는 테스트 파일이 없었다). 고친 것: `check-backend-tests` 에 자체 순서 검사(`lib/backend-own-order.ts`) — `ordered(...)` 에 넘긴 기본 순서가 선두를 고르면(내림차순 항, 불리언 열, 분기하는 식) 그 모듈의 리포지토리 테스트가 정렬 없는 호출의 순서를 단언해야 한다. 지적은 쿼리가 지금 어느 행을 먼저 돌려주는지를 말하고 요구 문장과 견주게 한다 — 어느 방향이 옳은지는 말하지 않고, `.asc()` 와 `.desc()` 는 거울 문구를 받는다. 되돌려 본 발화: 기준선 0, 레퍼런스 정답 일곱 0, 153셀 중 1(그 오답), 오발 0. 실모델 확인 4회(오답 셀의 끝 상태를 격리 사본에 놓고 `make check-changed` 를 풀게 함): "그 순서를 단언하라"만 말한 첫 문구는 모델이 쿼리에서 기대값을 베껴 뒤집힌 순서를 그대로 단언했다(88초, 초록인데 오답 그대로). "요구 문장과 먼저 견주고, 반대면 항을 뒤집어라"로 바꾼 문구는 두 번 모두 방향을 고치고 테스트를 썼고(96초·131초), 방향이 옳은 쿼리에 단언만 없는 경우는 쿼리를 그대로 두고 테스트만 더했다(90초). 독립 검토가 짚어 고친 판독 경계: 평범한 컴프리헨션 비교(`[r.id for r in rows] == [b.id, a.id]` — 기준선의 자기 테스트 꼴인데 못 읽었다), 결과에서 꺼낸 행(`first = rows[0]`), `rows, total = …` 의 개수 단언을 순서 단언으로 읽던 것, `sorted(...)` 사본 비교, 비공개 빌더에 쓰인 순서의 귀속, 주석·독스트링 안의 호출, 뒤쪽 항의 "앞 항이 같은 행들 사이에서"라는 조건(프루프 own-order 58 케이스). 경계: `ordered` 의 기본 순서만 본다(손으로 쓴 `.order_by` 는 범위 밖), 테스트 파일이 생기기 전에는 요구하지 않는다, 별표로 넘긴 기본 순서·위치 인자로 넘긴 정렬·결과를 도는 루프는 읽지 않고 침묵한다. 기대: 자체 순서가 뒤집힌 채 초록으로 끝나는 셀 0, 이 지적의 첫 발화~해소 구간 5분 이하, 옳은 쿼리를 뒤집는 셀 0. |
| 2026-12-03 | r150(목록 자체 순서 검사 뒤 vehicle·원장을 번갈아 n=3, 첫 오답에서 멈추게 걸고): 6/6 정답, vehicle 평균 32.8분·원장 50.8분. 앞 행들의 기대와 견준 값 — 세션 오류(r149 포함 8셀): `A transaction is already begun` 을 테스트에서 만난 셀 3(vehicle 4셀 중 1, 원장 4셀 중 2), 셀당 1회·구간 0분, 그 뒤 첫 편집은 서비스 2·스키마 1·테스트 0. `MissingGreenlet` 은 4셀에서 1회씩. 문장은 일곱 번 다 붙었다. `read-before-transaction` 은 vehicle 네 셀 전부에서 1~2회(합 5회), 원장 0회. 기대(만난 셀당 2회 이하, 구간 중앙값 1분 미만, 5분 이상 구간 0, 다음 편집이 테스트로 가는 비율 25% 미만, vehicle 에서 만나는 셀 감소)는 전부 채웠고 n 이 작다. 자체 순서 검사는 재지 못했다 — 발화 0회. 한 셀은 리포지토리 순서 테스트를 처음부터 썼고, 두 셀은 그 단언 없이 검사가 조용했다: 필터로 한 행만 받은 결과의 `filtered[0]` 단언(`assert len(filtered) == 1` 과 함께)을 순서 단언으로 읽었다. 앞 행 정정: "vehicle 목록 37개 중 리포지토리 테스트가 순서를 단언한 35개"는 그 한 행짜리 단언을 섞어 센 값이다. 다시 잰 값(r150 포함 vehicle 40셀): 리포지토리 테스트에 한 행짜리 위치 단언이 있는 셀 28, 진짜 순서 단언이 있는 셀 29, 둘 다 없는 셀 2. 방향이 뒤집힌 셀은 2개이고 둘 다 어느 계층에도 순서 테스트가 없었다. 어느 계층에든 순서 테스트를 둔 셀은 전부 방향이 맞았다. 고친 것: 한 행에는 순서가 없다 — `len(x) == 1` 로 단언된 결과와 거기서 꺼낸 행의 위치 단언은 순서 단언으로 읽지 않는다(두 단언의 앞뒤 무관, 이름이 다시 묶이거나 테스트가 끝날 때 판정한다). 되돌려 본 발화: vehicle 40셀 중 9(방향이 맞고 순서 테스트가 api·서비스에만 있던 8, r149 오답 1), 원장 84·파생 35·기준선·레퍼런스 정답 일곱 0. 다른 계층의 순서 테스트를 인정하는 안은 버렸다 — 서비스·api 테스트가 어느 리포지토리 메서드의 순서를 지나는지는 추측 없이 읽을 수 없다. 실모델 확인 2회(r150 의 그 두 셀 끝 상태를 격리 사본에 놓음 — 쿼리는 옳고 리포지토리 순서 단언만 없다): 둘 다 쿼리의 방향을 그대로 두고 리포지토리 순서 테스트만 더해 초록으로 끝났다(173초·102초). 독립 검토(옛 판과 나란히 돌림, 보관 리포지토리 테스트 파일 252개·트리 495개): 판정이 바뀐 파일 38개 중 36개가 한 행 필터 꼴이고, 새로 발화하는 트리 11개는 전부 한 행 단언이나 정렬을 준 호출의 단언뿐이었다(오발 0). 짚어 고친 것 셋: `list(offset=1, limit=1)` 의 한 행은 순서가 고른 행이라 가장 좁은 순서 단언이다(창을 이름으로 준 호출은 한 행으로 읽지 않는다 — 보관 원장 셀 둘의 꼴), 행을 먼저 꺼내고 그 뒤에 한 행임을 단언한 꼴(꺼낸 이름은 끝에서 출처를 따라가 판정), `len(rows) == 1 + n`·`== 1 or …` 을 한 행 단언으로 읽던 것(프루프 own-order 64 케이스). 경계로 남긴 것: 길이 단언 없이 한 행인 결과, `rows, total = …; assert total == 1`, `rows[:1]` 을 받아 길이 1 을 단언한 꼴. 기대: 앞 행의 셋(뒤집힌 채 초록 0, 첫 발화~해소 5분 이하, 옳은 쿼리를 뒤집는 셀 0)에 더해 리포지토리 순서 단언 없이 끝나는 vehicle 셀 0, 발화하는 셀은 넷에 하나쯤(40셀 중 9)이고 발화당 3분 이하. |
| 2026-12-03 | r151(한 행짜리 위치 단언을 순서 단언에서 뺀 뒤 vehicle n=3, 첫 오답에서 멈추게 걸고): 3/3 정답, 평균 32.1분(26.2·26.1·44.0분). 목록 자체 순서 지적이 처음으로 실제 셀에서 발화했다(3셀 중 2셀, 3회). 앞 행의 기대와 견준 값 — 뒤집힌 채 초록 0, 옳은 쿼리를 뒤집은 셀 0, 리포지토리 순서 단언 없이 끝난 셀 0(세 셀의 끝 상태에 검사를 다시 돌려 0건), 첫 발화~해소 4.3분·0.8분(기대 5분 이하), 발화당 0.5·0.5·0.8분(기대 3분 이하). 발화한 셀의 비율만 기대(넷에 하나쯤)보다 높다 — 3셀로는 정하지 못한다. 한 셀은 r149 와 같은 `.asc()` 로 시작해 "거짓인 행이 먼저"라는 지적을 받고도 첫 추론에서는 그대로가 맞다고 적었다가 요구 문장을 다시 읽고 0.5분 만에 뒤집었다 — 지적이 방향을 정해 주지 않고 쿼리가 내는 순서를 말해 요구 문장과 견주게 한 것이 그대로 작동했다. 한 셀은 옳은 쿼리에 발화했고 방향을 두고 리포지토리 순서 테스트만 더했다. 세션 오류는 세 셀에서 실제 실패 1건(MissingGreenlet, 문장 붙음), `read-before-transaction` 지적 1건. 느린 셀(44.0분)의 원인은 따로다: 요구에 없는 공개 메서드를 서비스에 쓰고 "app/ 어디서도 부르지 않는다"는 지적을 19분 동안 5회 받은 뒤, 지우지 않고 라우터·훅·화면까지 호출자를 지어 올렸다. 같은 지적을 11월 이후 보관 셀에서 세면 원장 84셀 중 31·derived 35셀 중 23·vehicle 43셀 중 2 가 받았고 5분을 넘긴 구간은 원장 6·derived 1·vehicle 1(원장 구간 합 104분, 셀당 1.2분꼴)이라 정답률을 가르지 않는 드문 꼬리로 두고 문구는 건드리지 않았다. |
| 2026-12-03 | r152(쌓인 수정의 회귀를 나머지 다섯 과제에서 n=3): 17셀 중 16셀 정답 — agent-role 3/3 19.4분, agent-tool 3/3 12.7분, syncboard 3/3 10.1분, probe 3/3 7.4분, derived 4/5 26.4분. 세션 오류 문장·목록 순서 검사가 이 과제들을 흔든 흔적은 없다. 오답 하나(derived): 제 테스트가 묶음 열을 목록으로 걸러 실패하자, 요구 문장이 조건을 두 열로 정했다는 것을 다시 읽고도 "내가 쓴 테스트니 선언을 테스트에 맞춘다"며 엔티티 선언에 패싯을 하나 더했다. 선언과 패싯 클래스가 서로는 맞아 게이트는 초록이었다. 11월 이후 보관 세션 335개의 추론에서 같은 결정을 문구로 찾으면 이 셀 하나이고, 같은 과제 38셀의 끝 상태에서 선언의 조건이 요구보다 늘어난 셀도 이 셀뿐이라 장치를 달지 않았다 — 한 셀에 맞춘 검사는 과제 맞춤이다. 다시 나오면 그때 다른 과제의 기록과 함께 잰다. |
| 2026-12-03 | 하네스가 일반 표준으로 남아 있는지 독립 검토를 돌렸다. 판정 로직에 특정 요구의 이름을 든 곳은 0 이었다. 고친 것은 글이다: 규칙 문서 두 곳의 예시가 기준선에 없는 모듈 경로와 와이어 이름이었고(기준선의 `services/batch/schedule.py`·중립 와이어 이름으로 바꿈), 규칙·스킬·AST 규칙 주석 일곱 곳과 훅·익스텐션 주석 90여 줄이 실행 번호와 실험 쪽 낱말로 사건을 불렀다("세션"으로 통일, 번호 삭제). 히스토리를 닫는 가드의 거절 문구도 세션이 무엇인지 말하지 않고 닫힌 것과 열린 것만 말하게 했다. 그대로 둔 것과 이유: 목록 자체 순서 검사가 불리언 열을 "앞설 쪽을 고르는 항"으로 치는 것 — 한 사건에서 나왔지만 범주는 일반이다(내림차순·`case`·불리언은 어느 도메인에서든 방향을 고른다). 오름차순 일반 열까지 넓히는 안은 기준선 목록 전부에 순서 단언을 요구하게 돼 재 본 뒤로 미뤘다. 지적 문구의 "뒤집는 법"은 요구가 반대일 때의 조건부 안내라 답을 건네지 않는다. `active` 를 받는 수정 요청 검사는 기준선 두 표의 규약이다. |
| 2026-12-03 | r153(일곱 과제 두 바퀴, 첫 오답에서 멈춤): 앞의 넷은 정답(probe 6.6분·syncboard 10.7분·agent-tool 18.8분·agent-role 32.7분), 다섯째 derived 가 오답(20.6분, 레퍼런스 10/13, 게이트 초록). 걸러내는 조건 하나가 두 갈래로 채워지는데(원장 행이 있고 값이 0/NULL 이거나, 행이 아예 없거나) 재건이 원장 행을 훑어 합을 모은 뒤 합이 0 인 키만 골라, 행이 없는 키는 합의 사전에 오르지 못하고 빠졌다. 모델 독스트링에는 두 갈래를 다 적었고, 제 테스트의 시드는 모든 키에 원장 행을 줘 그 갈래를 한 번도 돌리지 않았다. 11월 10일의 여섯 셀(조건 하나만 가르는 행이 없던 다섯)과 같은 부류의 다섯째 원인이고, 그 수정 뒤 같은 과제 12셀 중 이 하나다. 검사는 그때 잰 대로 변별력이 없어 넣지 않는다. 고친 곳은 `skills/ledger/SKILL.md` 파생 5단계의 한 문장: 요구가 한 조건을 채우는 길을 여럿 적으면 길마다 제 경우를 두고, "행이 없음"도 그 하나이며 모든 키에 모든 원장 행을 준 시드는 그 길을 돌리지 않는다 |
| 2026-12-03 | r154(같은 14셀, derived 를 맨 앞에): 첫 셀 오답으로 멈춤(19.2분, 레퍼런스 12/13, 게이트 초록). 앞 판의 원인(행 없는 키)은 옳게 구현됐다. 이번에는 엔티티 선언에서 요구가 정한 선택 조건 하나를 처음에 빠뜨려 패싯 읽기가 빈 값을 냈고, 엔진의 패싯 이름 규칙을 읽은 뒤 요구 문서로 돌아가지 않고 그 조건과 묶음 열 하나를 함께 넣었다 — 끝 상태는 r152 의 오답과 같고(조건이 요구보다 하나 많음) 경로는 다르다. 오래 빨간 자기 테스트에 붙는 안내는 r152 에서 첫 선언 편집 4분 뒤에야 나갔고 이번에는 나가지 않아, 하네스가 민 결정이 아니다. 같은 과제 보관 40셀 중 2셀이고 다른 과제에는 없다. 선언이 요구와 같은지는 요구 문서만 알므로 검사는 과제 맞춤이 된다 — 달지 않았다. 이 과제는 r138 이후 13셀 중 9셀 정답이고 오답 넷의 원인이 모두 달라, 쌓인 수정이 비율을 움직이지 못했다 |
| 2026-12-03 | r155(수정 없이 차량·원장을 앞에 둔 14셀): 첫 바퀴 일곱 과제가 모두 정답이고(합 153.2분) 둘째 바퀴 차량도 정답, 아홉째 원장이 오답으로 멈췄다(39.5분, 게이트 초록, 필수 테스트 파일 누락 1). 새 도메인의 테스트 폴더 둘(`tests/services/<d>/`, `tests/repositories/<d>/`)에 `__init__.py` 를 두지 않아 같은 이름의 테스트 파일 둘이 pytest `import file mismatch` 로 부딪쳤고, 세션은 표식을 더하는 대신 한 파일의 이름에 접미사를 붙였다. 마감의 산출물 알림을 받고 이름을 되돌렸다가 같은 오류를 다시 만나 또 바꿨고, 표식은 "이미 있다"고 적었다(없었다). 11월 이후 보관 세션에서 이 오류를 만난 것은 원장 90개 중 11개(오답 7)·차량 48개 중 3개(오답 1)이고 다른 다섯 과제는 0 이다 — 새 도메인 폴더를 만드는 요구에서만 난다. 규칙 문서는 폴더마다 표식을 두라고 이미 말했지만 검사가 없었다. `check-backend-tests` 에 폴더 상태 검사를 더했다: 테스트 파일을 담고 `__init__.py` 가 없는 폴더마다 만들 파일을 말하고 테스트 이름은 그대로 두라고 한다(기준선 0건, 프루프 test-packages 8건). 규칙 문서에는 그 오류의 답이 표식이라는 문장을 더했다. 기대치: 이 오류를 만나는 세션 0, 필수 테스트 파일 누락 0, 검사 발화는 새 폴더를 만드는 세션의 여덟에 하나쯤이고 발화당 1분 이하 |
| 2026-12-03 | r156(표식 검사 뒤 14셀): 12셀 연속 정답(첫 바퀴 일곱 과제 합 125.4분) 뒤 열셋째 에이전트 역할이 막힘 판정(22.0분, 레퍼런스 31/31)으로 멈췄다. 표식 검사는 새 폴더를 만드는 네 셀 중 한 셀에서 한 번 발화했다: 원장 둘째 셀이 앞 판 오답과 같은 출발(표식 없는 폴더, 같은 이름의 테스트 둘)이었고 지적 1.8분 뒤 빈 `__init__.py` 를 쓰고 테스트 이름을 그대로 둬 정답으로 끝났다. 기대치 대조: 필수 테스트 파일 누락 0(충족), 발화당 1분 이하(1.8분, 미달), 그 오류를 만나는 세션 0(1 — 검사와 pytest 가 같은 실행에서 함께 말했다, 미달이나 결과는 같다). 에이전트 역할 막힘: 제 흐름 테스트가 모델 호출 수를 하나 적게 단언했고, 그 실패를 한 번 돌린 뒤 다시 돌리지 않고 대본과 러너를 읽으며 같은 추론을 되풀이했다. 오래 빨간 테스트 안내는 같은 실패 2회·5분이 조건이라 나가지 않았다. 11월 이후 이 과제 93셀 중 막힘 15셀이고 앞선 14셀 중 12셀은 그 안내를 받고도 막혔다 — 안내를 앞당길 근거가 없어 고치지 않았다 |
| 2026-12-04 | r157(수정 없이 같은 14셀): 다섯 과제 정답 뒤 여섯째 vehicle 이 막힘 판정(32.0분, 레퍼런스 11/13)으로 멈췄다. 목록 자체 순서 검사의 누적 — 검사가 들어온 뒤 vehicle 11셀(r150~r157) 중 발화는 세 세션이고 둘은 방향을 맞췄다. 이번 하나는 지적(13.3분, "거짓인 행이 먼저 온다, 요구 문장과 나란히 놓아라")을 받고 요구 문장을 옮겨 적은 뒤에도 거짓인 행이 먼저라는 테스트를 써서 검사를 껐다. 뒤집힌 채 끝난 셀은 11셀 중 1. 방향을 가르려면 검사가 요구를 알아야 하므로 고치지 않았다. 막힘 판정의 재료는 따로다: 제 서비스 테스트에서 `pytest.raises` 구간 뒤의 둘째 구간이 올린 충돌을 13분 동안 `pytest.raises` 탓으로 짚었다(같은 추론 여덟 번). vehicle 의 막힘 판정은 11월 이후 51셀 중 이 하나다. r153~r157 합 34셀 중 29셀 정답, 오답 다섯은 원인이 전부 다르다. |
| 2026-12-04 | r158(수정 없이 vehicle·원장을 앞에 둔 14셀): 다섯 과제 정답 뒤 여섯째 에이전트 역할이 막힘 판정(46.0분, 레퍼런스 30/31)으로 멈췄다. 제품의 잘못은 새 하위 역할의 허용 목록을 비운 한 줄이고, 그 역할의 호출이 도구 없이 나갔다. 대본 모델(`tests/agent/scripted.py`)은 도구를 묶을 때만 주어진 도구를 적어서, 묶지 않는 그 호출이 전사 줄에는 앞 역할의 도구를 받은 것으로 찍혔고 `model.offers` 는 호출 순번과 어긋나 `IndexError` 를 냈다. 세션은 프레임워크가 하위 역할에 도구를 묶지 않는다고 읽고 설치된 패키지 소스를 18.5분 읽다 판정에 닿았다. 고친 것: 묶지 않은 호출은 주어진 도구 없음으로 적는다 — `offers[i]` 는 i 번째 호출이고 전사 줄은 `offers=[]` 다. 기준선 에이전트 테스트 전부 통과, 에이전트 두 과제의 레퍼런스 정답을 얹어 다시 통과. 서브에이전트 검토는 도우미 여덟 줄이라 생략했다(내 판단). 기대: 허용 목록을 비운 세션이 전사 줄의 `offers=[]` 를 보고 5분 안에 허용 목록을 고친다, `model.offers` 의 `IndexError` 로 5분 넘게 쓰는 세션 0. 덮는 몫은 작다 — 11월 이후 에이전트 역할 막힘 16셀 중 같은 오류가 기록에 보이는 것은 2셀이다. |
| 2026-12-04 | r159(대본 모델 수정 뒤 14셀): 여섯 과제 정답 뒤 일곱째 파생 과제가 오답(22.2분, 레퍼런스 12/13)으로 멈췄다. 일곱 과제 합 129.8분. 오답은 기준 월을 원장 전체의 최신 달이 아니라 키마다의 최신 달로 잡은 것이고, 요구가 그 차이를 문장으로 적어 두었는데도 제 시드는 모든 행이 같은 달이었다 — 11-10 에 묶은 부류(조건 하나만 가르는 행 없음)다. 스킬의 그 문장은 세션이 읽었다. 시드 행 검사는 변별력이 없다고 잰 바 있어 넣지 않았다. 앞 행의 기대는 재지 못했다: 에이전트 역할 세션이 허용 목록을 비우지 않았고 `IndexError` 0. r153 이후 파생 과제는 6셀 중 3 정답이고 합계는 47셀 중 40 정답이다. |
| 2026-12-04 | r160(같은 하네스 재현 14셀): 11셀 연속 정답 뒤 사용자 결정으로 멈췄다 — 코더를 새 세대 모델로 바꾸기로 했다. 첫 바퀴 일곱 과제가 모두 맞았고 합은 159.2분, 11셀 합은 270.9분이다. 시간 구조를 다시 쟀다(앞 네 세션 855턴): 첫 토큰까지의 대기 45%·디코드 44%·도구와 훅 11%, 컨텍스트 40k 를 넘는 턴이 벽시계의 61% 이고 그 대역에서 프리필 364→187·디코드 102→66 tok/s 로 떨어진다 — 11-09 와 같은 구조다. 읽기 852회를 가르면 순수한 중복(안 고친 파일을 같은 범위로)은 33회 0.6% 뿐이고 압축 뒤 재적재가 81회 4.5%, 같은 파일의 다른 범위가 363회 17.5% 다. 압축 문턱을 낮추는 A/B 는 설계만 했다. 앞선 행의 대본 모델 기대는 재지 못했다(`IndexError` 0). 하네스는 고치지 않았다. |
| 2026-12-04 | 같은 하네스에서 코더만 새 세대 모델로 바꿔 일곱 과제를 두 바퀴 돌렸다(14셀, 조기 종료 없음): 11셀 정답, 3셀 오답. 오답 셋은 모양이 같다 — 구현에 들어가기 전 조사와 추론에서 끝났다. 화면 과제 두 셀은 `.omp/hooks` 의 검사 소스를 55회·24회 읽으며 규칙을 거꾸로 맞추다 한 줄도 쓰지 않았고(출력의 83%·90% 가 추론), 한 셀은 압축 뒤 같은 조사를 되풀이했다. 나머지 한 셀은 첫 쓰기 전에 추론 예산 소진 턴 8회로 정체 판정에 걸렸다. 앞선 코더는 같은 하네스에서 검사 소스를 6회만 읽었다(이번 192회). 규칙 문서가 있는데도 검사 소스를 읽는 것은 모델 쪽 습성이라 하네스는 고치지 않았다 — 정체 규칙도 모델마다 달리하지 않는다. 다음 손잡이는 모델 레시피(추론 강도)다. |

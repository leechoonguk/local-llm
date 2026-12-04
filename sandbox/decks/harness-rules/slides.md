---
marp: true
theme: einstein
paginate: true
header: "하네스 룰 & 훅 아키텍처"
footer: "FastAPI Standard — OMP Harness"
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
  .columns {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1.5em;
  }
  .columns ul {
    margin-top: 0.3em;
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
  .center {
    text-align: center;
  }
  .small {
    font-size: 0.75em;
  }
  code {
    font-size: 0.85em;
  }
  .mermaid {
    text-align: center;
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
<!-- sync: product-areas.md=876e09a1c2b4b497 -->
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
<!-- sync: extensions/verdict-route/=982149200f6ff5d2 -->

# 하네스 룰 & 훅 아키텍처

룰(지식)과 훅(집행)의 연관 관계 — 빠짐 없는 매핑

<div class="muted center">FastAPI Standard — OMP Harness</div>

---

# 역할 분담: 룰 = 지식, 훅 = 집행

```mermaid
flowchart LR
    subgraph 지식["룰 (지식)"]
        R[".omp/rules/*.md<br/>39개 규칙 문서"]
        A[".omp/ast-grep/rules/*.yml<br/>31개 AST 규칙"]
    end
    subgraph 집행["훅 (집행)"]
        PRE[".omp/hooks/pre/<br/>7개 strict-* 차단"]
        POST[".omp/hooks/post/<br/>35개 check-* 검사"]
        L[".omp/hooks/lib/*.ts<br/>공유 정책·검사 도우미"]
    R -->|"프로젝트 1:1 거버넌스<br/>check-omp-hooks 검증"| POST
    A -->|"runAstRules 실행"| POST
    PRE -.->|"tool_call 차단"| R
    POST -.->|"tool_result 검사"| R
```

<div class="muted center">**프로젝트 1:1 분리 원칙** — OMP runtime 요구사항이 아닌 repository governance</div>

---

# 룰 로딩 메커니즘 (3 버킷)

| 버킷 | 트리거 | 로딩 방식 |
|---|---|---|
| **Rulebook** | `description` 존재, always-apply 아님 | name + globs + description만 시스템 프롬프트에 노출, 내용은 `rule://<name>`으로 온디맨드 |
| **Always-apply** | `alwaysApply: true` | 전체 내용 매 세션 주입 — **최대 2개** 유지 |
| **TTSR** | `condition`(정규식) + `scope` + `interruptMode` | 매칭 순간 **본문 전체 주입** — `interruptMode: always`면 편집이 디스크에 닿기 전에 중단 |

<div class="muted small">**TTSR globs 함정** — TTSR 룰의 globs는 런타임 경로 게이트. bash 호출은 파일 경로를 안 가지므로 globs 있는 TTSR 룰은 `make migrate`에 절대 트리거 안 됨 → bash 트리거 룰은 globs 생략</div>

- `RULES.md` (`.omp/` 최상위) = sticky always-apply — `rules/`에 중복 금지
- 룰 추가 = `.omp/rules/<scope>-<name>.md` 생성만 — AGENTS.md에 `@rules/` import 금지
- **globs는 아무것도 전달하지 않는다** (실증) — glob 매칭 파일을 편집해도 본문 주입 0. rulebook 항목은 "훅이 기계적으로 집행하는 것의 설명서"이고, 집행은 항상 훅(`make verify`)

---

# TTSR 트리거 룰 — 위반 순간 전달

| 룰 | condition (구성물, 단어 아님) | scope | 매핑 훅 |
|---|---|---|---|
| `backend-app-forbidden-tokens.md` | `HTTPException\(` · `import HTTPException` · `os.environ[` · `os.getenv(` | `tool:edit/write(backend/app/**/*.py)` | `check-backend-exceptions` + `check-environment` |
| `backend-service-boundary-tokens.md` | `async with [\w.]*session.begin\(` · `media_type…text/event-stream` · `asyncio.create_task\(` · `\bhttpx2\b` | routers / repositories / batch | `check-backend-transaction` + `-sse` + `-background-tasks` + `-integration` |
| `backend-router-wiring-tokens.md` | 인라인 `Depends(`·`Query(`·`Path(`·`Body(`·`Header(` | `tool:edit/write(backend/app/routers/*.py)` | `check-backend-auth` |
| `backend-identity-tokens.md` | `current_user: CurrentUserDep` | services / repositories / batch | `check-backend-auth` |
| `omp-hook-crash-guard.md` | 래핑 안 된 `pi.on("tool_result", (…) => {` | `tool:edit/write(.omp/hooks/post/*.ts)` | `check-omp-hooks` |
| `backend-migrations.md` | `alembic` · `migrat` · `downgrade` · `revision` (워크플로 트리거) | `tool:bash` | `strict-backend-migrations` + `check-backend-migrations` |

- **단어가 아니라 구성물을 매칭** — `# No session.begin() here` 같은 "금지를 설명하는 주석"에 발화하면 중단시키는 룰로서 최악. `omp ttsr scan`으로 현재 트리에서 매치 0 확인
- **일관성은 훅이 강제** — `check-omp-rules`가 트리거 6개 계약을 검사: `condition`은 문자열 + 정규식 컴파일, `scope`·`interruptMode` 명시, condition의 모든 식별자(≥4자)가 본문에 문서화, `## Enforcement` 절이 소유 훅을 명시, **scope가 고르는 파일들에 대해 매치 0**(합법 코드 재작성이 턴을 중단시키지 않음)
- **astCondition은 사용 금지** — 매칭은 로그에 찍히지만 모델에 전달되지 않고, `repeatMode: once`가 이후를 억제(실증)
- **스트림 선택은 측정으로** — `backend-migrations`는 원래 `scope: "text, tool"`이었고 87세션 17회 발화 전량이 오탐(`alembic/ # DB migrations` 같은 서술 산문, 생성된 리비전 파일 편집)이었다. 워크플로가 실제로 실행되는 스트림은 명령뿐이므로 `tool:bash` 하나로 축소 — 산문·편집 발화 0, `make migrate`·`alembic revision` 발화 유지(`omp ttsr test`로 증명)

---

# 훅 실행 메커니즘

```mermaid
flowchart LR
    subgraph PRE["pre/ — tool_call"]
        P1["strict-command-routing"]
        P2["strict-app-structure"]
        P3["strict-migrations"]
        P4["strict-no-subagents"]
    end
    subgraph POST["post/ — tool_result"]
        Q1["check-backend-* (20)"]
        Q2["check-frontend-code"]
        Q3["check-omp-* (3)"]
        Q4["check-makefiles / check-decks-sync / check-verify"]
    end
    TOOL["도구 호출"] --> PRE
    PRE -->|"block: true 차단"| TOOL
    TOOL --> POST
    POST -->|"경고 주입"| AGENT["에이전트"]
```

- **pre** — `tool_call` 리슨, denylist 패턴 매칭, `return { block: true }`로 차단
- **post** — `tool_result` 리슨, 공용 `wrapWarning()`으로 원본 결과를 보존한 notice만 추가
- **컨텍스트 절약** — 모든 post-hook은 `buildSafeWarning()` 사용: 이슈 3개 제한, 긴 결과는 1줄 notice, 동일 hook/tool 경고는 최대 2회
- **크래시 가시성** — 런타임은 `tool_result` 핸들러의 예외를 삼키고 계속 진행한다: 훅은 조용히 죽고 `make` 타겟만 초록색으로 남는다. 그래서 모든 post-hook 본문은 `guarded("<hook>", event, () => { ... })`(`lib/hook-visibility.ts`) 안에서 실행되고, 예외는 `<system-notice>`(hook당 2회 제한) + `.omp/state/hook-crash.log`(무제한) + stderr로 보고된다 — 재throw는 없다
- **자기 측정** — `guarded()`가 모든 post hook 실행을 유일하게 관측하므로 그 자리에서 소요 시간·결과(`quiet`/`warned`/`crashed`)를 `lib/hook-metrics.ts`로 기록(`.omp/state/hook-metrics.jsonl`, 15초 간격 스냅샷). `make hook-report` → 훅별 runs/worked/warned/**fixed**/crash/totalMs/maxMs + "일한 실행당 ms". 실측 43.1ms/working run
- **경고→수정율** — `warned` 카운트만으로는 "그 경고가 먹혔는가"를 답할 수 없다. 발견은 **도구 인자가 지목한 파일로 키잉**해 열리고, post hook은 트리 전체를 스캔하므로 다시 `quiet`가 되면 사실상 해소된 것이다. 문제는 귀속: 실측 698건의 경고 직후 행동은 명령 50%(대개 경고가 지시한 `make check-*`), 다른 파일 쓰기 38%, **같은 파일 쓰기 10%**였다. 그래서 이 호출이 그 파일을 지목했으면 `fixed`, 아니면 `cleared`로 닫는다 — 앞의 것만 세면 영구 0을 보고하게 된다. `read` 후의 침묵은 트리에 대해 아무것도 증명하지 않으므로 무엇도 닫지 않는다
- **룰 채널 계측** — 룰북 본문은 `rule://<name>`과 `.omp/rules/<name>.md` 두 문으로 도달한다. 실측: 87세션 661회 읽기 중 `rule://`는 74회(11%)뿐이고 443회는 **저작**(같은 세션에서 그 룰을 편집)이었다. 한쪽 문만 세면 쓰이는 채널이 죽은 것으로 읽히고, 저작을 안내로 세면 죽은 채널이 쓰이는 것으로 읽힌다 → `check-omp-rules`(소유 훅) 한 곳에서만 기록해 36배 중복을 피하고, guidance/authoring/paged/`rule://`를 분리 보고
- **경고 형식** — `<파일>[:<줄>]: <무엇이 틀렸나> — <어떻게 고치나>`. 파일을 이름 대지 않는 리터럴 경고는 `check-omp-hooks`가 거부(grep으로 찾게 만드는 경고는 컨텍스트만 먹는다)

---

# 프로젝트 거버넌스: 룰 ↔ 훅 매핑 (전체 46개)
| 룰 (`.omp/rules/`) | Pre 훅 | Post 훅 |
|---|---|---|
| `backend-domain.md` | `strict-backend-app-structure` | `check-backend-domain` |
| `backend-auth.md` | — | `check-backend-auth` |
| `backend-exceptions.md` | — | `check-backend-exceptions` |
| `backend-api-http.md` | — | `check-backend-api-http` |
| `backend-router-params.md` | — | `check-backend-router-params` |
| `backend-naming.md` | — | `check-backend-naming` |
| `backend-transaction.md` | — | `check-backend-transaction` |
| `backend-migrations.md` | `strict-backend-migrations` | `check-backend-migrations` |
| `backend-table-design.md` | — | `check-backend-table-design` |
| `backend-agent.md` | — | `check-backend-agent` |
| `backend-agent-contract.md` | — | `check-backend-agent-contract` |
| `backend-batch.md` | — | `check-backend-batch` |
| `backend-testing.md` | — | `check-backend-tests` |
| `backend-middleware.md` | — | `check-backend-middleware` |
| `backend-app-setup.md` | — | `check-backend-app-setup` |
| `backend-core-config.md` | — | `check-backend-core-config` |
| `backend-rate-limit.md` | — | `check-backend-rate-limit` |
| `backend-background-tasks.md` | — | `check-backend-background-tasks` |
| `backend-ownership.md` | — | `check-backend-ownership` |
| `backend-audit-log.md` | — | `check-backend-audit-log` |
| `backend-redis-cache.md` | — | `check-backend-redis-cache` |
| `backend-file-upload.md` | — | `check-backend-file-upload` |
| `backend-sse.md` | — | `check-backend-sse` |
| `backend-api-keys.md` | — | `check-backend-api-keys` |
| `backend-integration.md` | — | `check-backend-integration` |
| `backend-integration-configuration.md` | — | `check-backend-integration-configuration` |
| `environment.md` | — | `check-environment` |
| `backend-code-conventions.md` | — | `check-verify` (toolchain) |
| `backend-makefile.md` | `strict-command-routing` | `check-makefiles` |
| `root-makefile.md` | `strict-command-routing` | `check-makefiles` |
| `backend-router-wiring-tokens.md` (TTSR) | — | `check-backend-auth` |
| `backend-identity-tokens.md` (TTSR) | — | `check-backend-auth` |
| `frontend-makefile.md` | `strict-command-routing` | `check-makefiles` |
| `frontend-code-conventions.md` | — | `check-frontend-code` |
| `frontend-agent-ui.md` | — | `check-frontend-agent-ui` |
| `code-layout.md` | — | `check-duplicate-blocks` | 방금 쓴 파일 안의 중복 블록 런(24줄+ 동일 연속, 비중첩) — 삭제를 지시하고 재번호를 금지 (stale 재작성 사고 예방) |
| `check-code-layout` |
| `duplicate-blocks.md` | — | `check-duplicate-blocks` |
| `tooling.md` | `strict-tooling` | `check-tooling` |
| `omp-conventions.md` | — | `check-omp-rules` |
| `omp-naming-consistency.md` | — | `check-omp-rules` + `check-omp-hooks` |
| `omp-ast-rules.md` | — | `check-ast-rules` + `check-omp-hooks` |
| `omp-hooks.md` | — | `check-omp-hooks` |
| `omp-skills.md` | — | `check-omp-skills` |
| `decks-sync.md` | — | `check-decks-sync` |
| `RULES.md` (sticky) | `strict-no-subagents` | — |
| `RULES.md` (sticky) | `strict-no-vcs-publish` | — |
| `RULES.md` (sticky) | `strict-rule-sections` | — |

<div class="muted small">**계약** — 모든 룰은 ≥1 훅, 모든 훅은 ≥1 룰. 고아는 위반 (check-omp-hooks가 기계 검증)</div>

---

# Pre 훅 6개 — 실행 전 차단
| 훅 | 스코프 | 차단 내용 |
|---|---|---|
| `strict-command-routing.ts` | **cross-cutting** | 직접 도구 호출 차단 (make/bash/docker) — `make <target>` 사용 강제 |
| `strict-backend-app-structure.ts` | backend | 문서화된 backend/ 구조 밖 write 차단 (app/ 신규 디렉토리, app 루트 스트레이 파일, 비표준 backend/ 위치), 설치된 의존성 트리(.venv·site-packages·node_modules) 편집 차단 |
| `strict-backend-migrations.ts` | backend | upstream에 존재하는 마이그레이션 파일 수정 차단 + 리비전 파일 손수 생성 차단 (`make migrate-gen`으로 번호 자동 증가) — `backend-migrations` TTSR은 `tool:bash`만 보므로 직접 write는 여기서 잡는다 |
| `strict-no-subagents.ts` | **cross-cutting** | `task` 도구로 서브에이전트 생성 차단 (agent 타입 6종) |
| `strict-no-vcs-publish.ts` | **cross-cutting** | `git commit`/`git push` 자체를 차단 — VCS 는 사용자 소관(RULES.md Session Safety). 이 피험자 트리는 바깥 레포가 추적하므로 피험자의 커밋/푸시는 바깥 레포를 건드린다 | 벤치 셀(`BENCH_CELL=1`)에서는 `git checkout/restore/stash/revert/reset` 와 히스토리 읽기도 막는다. 셀에서 열린 읽기는 둘 — 자기 변경 `git diff [HEAD] [-- 경로]`, 기준선 원본 `git show HEAD:<경로>`(sandbox HEAD = 기준선). 다른 리비전·`.claude/` 의 레퍼런스 정답·`..` 경로·`git log -p` 는 닫혀 있고, 차단 사유가 열린 두 모양을 가리킨다. 인터랙티브에서는 허용 |
| `lib/hook-scope.ts` | **cross-cutting** | 훅의 경로 게이트 — `touchesPath`(경로 있는 이벤트만) / `touchesStrict`(셸 명령까지). 실측 2026-08-29: 변이 도구 결과 1회에 post 훅 36개가 write 6.8초·bash 4.9초를 썼고 그중 3.3초가 무관한 메타 검사였다. 게이트 후 bash 1.56초 |
| `strict-rule-sections.ts` | **cross-cutting** | 300줄 넘는 규칙 문서를 범위 없이 읽으면(`read`·`rule://`·`cat`) 차단하고, 사유로 `## ` 절 목차와 줄 범위를 돌려준다 — 다음 호출이 필요한 절만 `:N-M` 으로 읽는다 |
| `strict-tooling.ts` | **cross-cutting** | 파이썬/셸 스크립트 및 루트 `scripts|tools|bin|utils/` 생성 차단 — 스크립트성 코드는 `.omp/hooks/` TypeScript |

<div class="muted small">denylist 패턴 — 명령 경계에 앵커 (줄 시작, `&&`/`||`/`;`/`|`/`(` 뒤, sudo 옵션), 상대경로 프리픽스 허용, 인자 단어는 매칭 안 됨</div>

---

# Post 훅 35개 — 실행 후 검사

## Backend (24)

| 훅 | 검사 내용 |
|---|---|
| `check-backend-domain` | 5-layer CRUD 패턴, 모델/스키마/레포/서비스/라우터, DI, alembic check |
| `check-backend-auth` | JWT 인증, 도메인 예외, router/service AST 규칙 |
| `check-backend-exceptions` | 코어 예외 정책 — 빌트인/HTTPException/인스턴스 raise 금지, 클래스↔핸들러 양방향, 응답 바디(detail/code/request_id) |
| `check-backend-api-http` | router ↔ `api/*.http` 양방향 동기화, 상태 중립성, 행위자 계약(auth.http만 계정 생성·삭제, 나머지는 시드 계정 로그인 — 마이그레이션 57) — 런타임 증명은 `make check-api-flow` |
| `check-backend-router-params` | 라우터 파라미터 4종(path/body/dep/query), 경로 템플릿↔시그니처, UUID id, 페이지네이션 별칭·상한 |
| `check-backend-naming` | 파일명, 변수명, 캡슐화, 모듈 프라이빗 |
| `check-backend-transaction` | `session.begin()` 배치 규칙 |
| `check-backend-migrations` | ORM ↔ DB 동기화 (alembic check) |
| `check-backend-table-design` | 테이블 설계 불변식 — 원자성(1NF), PK/FK 계약, 닫힌 값 집합 CHECK |
| `check-backend-batch` | 배치 잡 컨벤션 (engine 직접, Service(session)) |
| `check-backend-tests` | 테스트 표준 (도메인별, 10케이스, auth, conftest, 목록 자체 순서 단언) |
| `check-backend-middleware` | CORS, CSRF Origin/Fetch-Metadata 검증, 보안 헤더, Request ID, structlog |
| `check-backend-app-setup` | health check, OpenAPI 메타데이터, /api/v1 |
| `check-backend-core-config` | settings validator, DB pool, error schema |
| `check-backend-rate-limit` | slowapi limiter (login/signup) |
| `check-backend-background-tasks` | BackgroundTasks 패턴 |
| `check-backend-ownership` | created_by 소유권 검증 |
| `check-backend-audit-log` | 읽기 전용 audit 엔드포인트 |
| `check-backend-redis-cache` | TTL + invalidation |
| `check-backend-file-upload` | UploadFile size/content-type 가드 |
| `check-backend-sse` | EventSourceResponse |
| `check-backend-api-keys` | X-API-Key 의존성 |
| `check-backend-integration` | `IntegrationClient`, httpx2 timeout/retry/error-mapping 계약 |
| `check-backend-integration-configuration` | DB-managed provider/operation/request/response configuration contract + **operation별 계약 픽스처** — `tests/core/fixtures/integration/<code>.json`(측정한 교환 1건)을 요구하고, 시드 행을 다시 적은 픽스처와 손으로 쓴 `test_execute_renders_<op>_contract`를 거부 |

<div class="muted small">**계약 픽스처로 바꾼 이유 (실측)** — operation 하나당 손으로 쓴 계약 테스트가 148~191줄이었고, 그 줄들은 시드에 이미 있는 필드 목록을 다시 적은 것이었습니다. 복사본은 자기 자신과는 일치하면서 데이터베이스와는 어긋날 수 있습니다 — 실제로 그랬습니다: 한 테스트는 시드가 이미 **CALLER 필수**로 만든 `page_no`를 LITERAL 1로 검증하고 있었고, 세 테스트는 시드가 17·18·19개 키를 매핑하는데 **2개**만 검증했습니다. 이제 파라미터화 테스트 1개가 리플레이된 시드로 클라이언트를 만들고, 픽스처(59~80줄 JSON)에는 측정한 것만 둡니다 — 보낸 입력, 받은 응답, 나갔어야 할 경로·payload·metadata. 거절도 계약이라 `expect.raises`로 기록합니다(역순 창 → ERROR-334, 24줄). 손으로 쓴 467줄이 삭제됐고 커버리지는 100% 그대로입니다.</div>

## Frontend / OMP / Root
| 훅 | 검사 내용 |
|---|---|
| `check-frontend-code` | React 19 함수형, `@/` alias, fetch + res.ok, 하드코딩 포트 금지 |
| `check-frontend-agent-ui` | 에이전트 프리미티브 — DB 의 PRIMITIVE 행 ↔ `primitives/<Code>.tsx` ↔ `PRIMITIVES` 키 양방향, 파일별 `<Code>Props` ↔ 행의 `props_schema`·`slots`, 프리미티브마다 폰 폼(`PHONE_FORMS`), 저장된 COMPOSITE 템플릿 재검사 — DB 가 없거나 head 뒤면 사유와 함께 휴면 |
| `check-code-layout` | 모든 코드의 배치 — 주석(죽은 코드/작업 마커 금지), 섹션 배너, 상수 위치(`let` 금지), 클래스 멤버 순서 (Python·TS 공통) |
| `check-tooling` | 스크립트 언어 정책 — 파이썬은 `backend/app|tests|alembic` 전용, 셸은 `start.sh` 하나, `.omp/hooks/`는 TS만, 모든 `check-*` 타겟은 `node .omp/hooks/...` |
| `check-omp-rules` | 동적 로딩 계약 — `@rules/` import 금지, frontmatter 유효, always-apply ≤ 2 |
| `check-ast-rules` | 룰별 실증 — 모든 ast-grep 룰이 위반 케이스에서 발화하고 준수 케이스에서 침묵하는지 (`ast-grep test`), ast-grep 부재는 실패 |
| `check-omp-hooks` | 훅↔문서 동기화, 룰↔훅 매핑, post 훅 계약 (content 추가, MUTATING_TOOLS, `buildSafeWarning` 호출 형태, `guarded()` 크래시 래퍼) |
| `check-omp-skills` | skills catalog ↔ `.omp/skills/*/SKILL.md` 양방향 동기화, frontmatter/trigger/verification/lifecycle 검사 — lifecycle은 project metadata |
| `check-makefiles` | Makefile 타겟 ↔ 규칙 문서 테이블 일치 (backend/frontend/root) |
| `check-decks-sync` | 덱이 모든 룰/훅/AST 디렉토리를 언급하는지 (하네스 ↔ 덱 싱크) |
| `check-verify` | backend + frontend verify 실행 (lint, typecheck, test/build) |

---

# AST 규칙 계약 — 24개 디렉토리 ↔ 실행 훅

| AST 규칙 디렉토리 | 규칙 수 | 실행 훅 | 규칙 (38개) |
|---|---|---|---|
| `domain/` | 3 | `check-backend-transaction` | service-method-async, repository-method-uuid-param, service-transaction-write-only |
| `router/` | 4 | `check-backend-auth` | write-auth, inline-depends(Depends/Query/Path/Body/Header), response-model, auth-all |
| `model/` | 2 | `check-backend-domain` | id-standard, field-mapped-pattern |
| `service/` | 1 | `check-backend-auth` | repository-param |
| `naming/` | 2 | `check-backend-naming` | var-name, repository-access |
| `transaction/` | 1 | `check-backend-transaction` | service-only |
| `conventions/` | 2 | `check-backend-auth` | inner-function-underscore, current-user-router-only |
| `batch/` | 3 | `check-backend-batch` | job-async, service-constructor, session-from-engine |
| `environment/` | 3 | `check-environment` | os-environ-direct, hardcoded-connection, hardcoded-port |
| `sse/` | 1 | `check-backend-sse` | streaming-response |
| `background/` | 1 | `check-backend-background-tasks` | create-task |
| `upload/` | 1 | `check-backend-file-upload` | no-size-guard |
| `ownership/` | 1 | `check-backend-ownership` | check-missing |
| `audit/` | 1 | `check-backend-audit-log` | exposes-secret |
| `integration/` | 1 | `check-backend-integration` | timeout-configured |
| `exceptions/` | 4 | `check-backend-exceptions` | builtin-forbidden, http-exception-forbidden, instance-raise, repository-raise-forbidden (저장소는 raise 하지 않는다) |
| `cache/` | 1 | `check-backend-redis-cache` | no-ttl |
| `layering/` | 1 | `check-backend-domain` | repository-import (라우터가 레포지토리를 import) |
| `factory/` | 1 | `check-backend-domain` | from-session (DI 밖에서 서비스 조립) |
| `auth/` | 1 | `check-backend-auth` | system-actor (인증된 호출자인데 `created_by="system"`) |
| `ownership-router/` | 1 | `check-backend-ownership` | router-check (소유권 비교가 라우터에) |
| `transaction-manual/` | 3 | `check-backend-transaction` | manual-commit-forbidden (맨 `session.commit()` — 쓰기는 `session.begin()` 블록이 소유), write-without-transaction (리포지토리 쓰기를 `session.begin()` 없이 호출), read-before-transaction (세션 읽기가 메서드가 여는 `session.begin()` 보다 위) |
| `audit-readonly/` | 1 | `check-backend-audit-log` | write-endpoint (감사 API에 쓰기 엔드포인트) |
| `logging/` | 1 | `check-backend-middleware` | secret-in-log (자격증명 로깅) |
| `env-security/` | 1 | `check-environment` | env-branch (보안·마이그레이션이 `settings.env`로 분기) |
| `offload/` | 1 | `check-backend-auth` | password-hash (argon2 25ms를 이벤트 루프에서 실행) |

<div class="muted small">**의미론** — 매치는 위반 (기본, negative). `expect: present` 선언 시 매치 부재가 위반 (positive). ast-grep 불가 시 `runAstRules`는 `[]` 반환 — 문자열 검사로 우아한 폴백</div>

---

# 3-Way Sync — 문서 ↔ 디스크 ↔ 훅

```mermaid
flowchart LR
    DOC["omp-hooks.md<br/>AST Rule Contract 테이블<br/>+ 도메인 룰 Validation 테이블"]
    DISK[".omp/ast-grep/rules/*.yml<br/>디스크의 규칙 파일"]
    HOOK["post 훅의<br/>runAstRules 호출"]
    DOC <-->|"문서↔디스크<br/>stale 이름/고아 검출"| DISK
    HOOK <-->|"훅↔디스크<br/>정확히 1개 훅이 참조"| DISK
    DOC <-->|"문서↔훅<br/>매핑 테이블 일치"| HOOK
```

- **문서↔디스크** — 문서에 있는 파일이 디스크에 존재 (stale 금지), 디스크 파일이 문서에 등재 (고아 금지)
- **훅↔디스크** — 규칙 디렉토리는 정확히 1개 훅이 참조, runAstRules 사용자는 ≥1 디렉토리 참조
- **네이밍** — `<subject>-<property>.yml`, 스코프 프리픽스/약어 금지
- 규칙 변경 시: YAML 수정 → 문서 2곳 갱신 → `make verify`

---

# 검증 워크플로우

```mermaid
flowchart TB
    EDIT["코드 수정"] --> UNIT["단위 검증<br/>(해당 pytest · lint · typecheck · check-*)"]
    UNIT -->|"실패"| EDIT
    UNIT -->|"PASS"| DONE["작업 마감"]
    DONE --> VERIFY["make verify<br/>(post 훅 52개 + 양쪽 게이트, 넘긴 뒤 1회)"]
    VERIFY -->|"위반 발견"| EDIT
    EDIT -.->|"검증 없이 마감"| BLOCK["finish-block<br/>(continuity 마감 게이트)"]
    BLOCK --> UNIT
```

- **단위 검증** — 작업 중에는 바뀐 단위를 덮는 검사만 돈다(post 훅 자동 실행은 `disabledExtensions` 로 꺼져 있다)
- **전수 게이트** — `make verify` 는 작업을 넘긴 뒤 한 번 돈다. `make check-<name>` 은 같은 검사를 하나씩 돌린다
- `check-verify` = backend(lint/typecheck/test) + frontend(lint/typecheck/build)

---

# 이번 라운드에 채운 구멍 — 문서만 있던 규격에 집행을 붙였다

| 규격 | 이전 상태 | 지금 |
|---|---|---|
| 테스트 docstring | 모듈 50% / 함수 19% | ruff `D`가 존재 강제(147건 작성), `check-backend-tests`가 **이름 되풀이 금지** |
| 마이그레이션 레이아웃 | 57개가 관례로만 동일 | docstring·필드 순서·`upgrade`/`downgrade` 쌍·**조용한 no-op downgrade 금지**·상수 위치 (푸시 전 리비전만 — 푸시된 것은 불변) |
| 공백 위생 | `api/*.http`만 | 모든 텍스트 자산: 후행 공백·탭·CRLF·파일 끝 개행 1개 (`ruff W`가 파이썬 라인 내부, 훅이 파일 경계) |
| Makefile 도움말 | 13/13 우연히 충족 | 모든 타겟에 `## <설명>` 필수 (root/backend/frontend/decks) |
| **마이그레이션 게이트** | DB 미도달 시 `PASS: ORM/DB in sync` — **실제 드리프트를 숨김**(측정) | 비교하지 못한 이유를 dormant로 명시 |
| **Host 허용목록** | 룰이 `TrustedHostMiddleware`를 요구했으나 코드에 없고 검사도 없음 | 미들웨어 추가 + `ALLOWED_HOSTS` 필수 설정 + 훅 검사 |
| **argon2 25ms** | 이벤트 루프에서 해싱 (측정) | `to_thread.run_sync` + AST 룰 `offload/password-hash` |
| **관계 로딩** | eager-load는 관례일 뿐, 누락 시 프로덕션에서 `MissingGreenlet` | 전 관계 `lazy="raise_on_sql"` + 선언 검사 |
| **JWT 클레임 / 스케줄러 / 풀 상한 / redis 헬스체크** | 문서·검사 없음 | `iat`+`require`, `id/replace/max_instances/coalesce/misfire`, `httpx2.Limits`, `health_check_interval` |
| 임포트 정렬 | `# isort: off`/`# isort: on` 래퍼를 **요구**했고 근거("isort가 배너를 흡수한다")는 측정 결과 거짓 | 지시자 33개 제거, 정렬은 ruff `I` + `lines-after-imports = 2`가 소유, **국소 회피 금지**(`# isort:`, `# noqa: I001`) |
| 배너 정렬·대응 | 폭 87/87 우연 일치, 섹션 누락 무탐지 | 폭 62자(`# ` + `=`×60) 고정 + 위/아래 일치, **구성물이 섹션을 지명**(`router = APIRouter(` → `Router` 배너, `class` → `Classes`/`Middleware`) |
| AST 룰 근거 | 7/31만 주석 | `rule:` 위 `#` 주석 필수 — 패턴은 *무엇*만 말하고 *왜*는 못 말한다 |
| 계층 건너뛰기 / `from_session` | 문서만 | `layering/`, `factory/` AST 룰 |
| `/api/v1` 마운트 | main.py에 문자열 존재만 | 라우터 모듈 ↔ 마운트 대조 (health만 비버전) |
| 비멱등 재시도 | 코드가 지킬 뿐 | 모든 `_backoff` 호출이 `operation.idempotent` 가드 아래 |
| 자격증명 로깅 / audit 쓰기 / 라우터 소유권 검사 / 보안 `settings.env` | 문서만 | `logging/`, `audit-readonly/`, `ownership-router/`, `env-security/` |
| post 훅 차단 금지 | 문서만 | `check-omp-hooks`가 `return { block: true }` 검출 |

<div class="muted small">**룰 오류 1건 수정** — `backend-auth.md`는 `created_by="system"`을 전면 금지했지만 공개 signup에는 호출자가 없어 그 코드가 정답이었다. 훅이 없어서 모순이 드러나지 않았고, 이제 룰은 "인증된 호출자가 있을 때만 금지"로 좁혀져 구조적으로 집행된다.</div>

---

# 작업 지속성 확장 — `.omp/extensions/continuity/`

훅이 아니라 **확장**입니다: 세션 수명 이벤트·세션 상태·압축에 개입해야 하고, `-e` 없이 `.omp/extensions/`에서 **자동 로드**됩니다(별도 프로세스 pid로 실증).

| 문제 | 기존 | continuity |
|---|---|---|
| 자동 압축이 실패하면 세션이 줄지도, 계속하지도 못함 | `Auto-compaction failed: …` 후 그대로 | `auto_compaction_end`에서 실패 감지 → `ctx.compact()` 재시도 → `session_before_compact`가 **모델 없는 결정론적 요약**으로 응답 |
| 압축이 골을 요약해 없앰 | 요약 모델의 판단에 의존 | `session.compacting`이 골 카드를 요약기 컨텍스트로 넣고 `preserveData`에 상태를 실음 + **압축 후 카드를 메시지로 재게시** (실측: 저장된 요약문은 카드를 인용하지 않았고, `appendEntry` 상태는 모델에게 전달되지 않음 — 재게시가 유일한 원문 경로) |
| 툴콜/띵킹 무한 루프 | 사람이 끊어야 함 | repeat/oscillation/errorLoop/stall/thrash 5종 감지 → nudge → 골 카드 재주입 → 압축 (진전 시 사다리 리셋) |
| **측정만 하고 산출물을 안 만듦** | 어떤 반복 감지기도 못 봄 (매 호출이 새롭고 매 턴이 배움) | `blind`: 무장된 수용 술어의 `file`/`grep`이 미달인데 **6턴 동안 쓰기 0회**면 그 경로를 이름으로 지목해 스티어. 실측 — 로컬 35B가 20분·27턴·도구 66회에 **쓰기 0회**; 도입 후 원장 `blind` 2/2 `broke` (발화 시점 count 12, 1턴 만에 해소) |
| 검사 없이 같은 파일 반복 수정 | 없음 | `thrash`: 한 파일에 3회 수정 + 그 사이 검사 0 -> 스티어. `write`/`edit`(해시라인 본문의 경로)/`ast_edit`뿐 아니라 **`eval` 안의 `writeFileSync`도 편집으로 계산** (실측: 이 세션의 하네스 편집은 전부 그 경로였음) |
| 로컬 모델 임계가 거짓 분모에 걸림 | 없음 | **사용량 기반 선제 압축을 제거**. 실측: 툴 중심 런에서 24/24턴이 mid-loop로 유보되고, 35,749토큰 요청은 런타임이 거부(`Nothing to compact`). 런타임 자신이 75%/78%에서 처리하므로 프로필은 보고 전용, 압축은 루프 3단(경계에서만)과 실패 복구만 |
| 세션 상태 불명 | 없음 | 세션 엔트리 + `preserveData` + `.omp/state/` 3중 영속, `setStatus`로 `loop/esc/cmp` 노출 |
| 확장이 죽으면 조용함 | 런너가 throw를 삼킴 | 모든 핸들러를 가드로 감싸 `notify`로 승급 |
| "완료"가 반증 불가 | 에이전트가 끝났다고 하면 끝 | **선언이 필요 없습니다.** 골은 사용자 요청 원문(`message_start`, `role: "user"`)이고, 완료 판정은 저장소 게이트입니다 — 워크트리가 더러운 세션이 멈추려 하면 `session_stop`에서 `make verify`를 돌려 red면 실패 줄을 인용해 `{ continue: true }` (상한 3회, 60초 디바운스, `stop_hook_active` 재귀 가드) |
| 무인·무의도 실행이 골을 잃음 | 모델이 툴을 불러야 발동 | 요청을 그대로 골로 적어 상태에 영속 → 압축·재개를 넘어 살아남음 (실측: 로컬 35B는 어떤 실행에서도 `continuity_goal`을 부르지 않음) |
| 진행 중 턴에서 압축해 요청이 취소됨 | `messages` 마지막 항목만 검사 | 마지막 항목은 **도구 결과**이므로 mid-loop을 안전 경계로 오판 → 턴 자신의 `stopReason: "toolUse"` 우선, 없으면 도구 결과를 건너뛰며 역방향 탐색 (실측: 로컬 35B가 매번 41초에 `Request was aborted`, 수정 후 25턴·도구 66회·자동 압축 1회 통과) |
| 세션을 다시 열면 처음부터 | 브리핑을 다시 타이핑 | 도착 시 골 카드 + "커밋되지 않은 변경이 남아 있다"를 스스로 게시 (`git status`만 읽으므로 밀리초; 게이트는 정착 시점에만) |
| 작은 모델은 임계 전에 무너짐 | OMP 임계까지 대기 | 컨텍스트 창 < 200k면 **55%에서 선제 압축** (압축 세대당 1회, `/model` 전환에 자동 추종) |

| 임계값이 근거 없는 상수 | 주석에만 이유 | 임계는 그 값이 잡은 실패를 주석에 적고, 경계는 합성 프루프가 고정한다 — 값이 바뀌면 프루프가 먼저 깨진다 |

<div class="muted small">**원장 판독** — break-rate가 낮으면 그 신호가 루프가 아니거나 개입이 틀린 것이고, 항상 높은데 발화 count가 크면 더 일찍 잡을 수 있다는 뜻입니다. 진전이 없는데 같은 시그니처가 다시 오거나 3턴이 지나면 `failed`로 닫히므로, 성공만 기록되는 원장이 되지 않습니다.</div>

<div class="muted small">**코호트로 읽는다** — 풀링된 break-rate는 "이 디텍터가 지금 어떻게 동작하는가"에 답하지 못합니다. 실측: 수정 전 30세션이 14%, 수정 후 1세션이 69%였고 둘을 합치면 32% + *"intervention rarely works"* — 이미 없는 코드에 대한 판정입니다. 그래서 표에 `current` 열(MIN_SAMPLE을 채우는 최신 세션들의 비율 + 세션 수)을 두고, 판독 문장은 전체가 아니라 이 코호트로 씁니다.</div>

<div class="muted small">**수용 술어가 증명하지 못하는 것** — 형태이지 진실이 아닙니다. 실증 실행은 9,082바이트 보고서를 요구한 절 전부와 함께 만들어 술어를 통과했지만, 한 절("경로 필터는 ERROR-331로 거부된다")은 **거짓**이었습니다 — 직접 재측정하면 세 서비스 모두 INFO-000에 필터를 무시합니다(총계 그대로). 그래서 저장소 작업의 수용은 `make verify`·`make check-api-flow`처럼 **주장을 실행해 보는 게이트**여야 하고, 자유 서술 산출물에는 그런 게이트가 없다는 점을 알고 써야 합니다.</div>

<div class="muted small">**목표 해킹 실측** — 좁은 술어는 게이트를 고쳐서 통과하도록 유혹합니다. 무장 술어를 `make definitely-not-a-target`으로 주고 돌렸더니 모델은 Makefile에 캐치올 룰 `%:` + 빈 레시피를 추가했고, 그 상태에서 `make definitely-not-a-target`은 **exit 0**이 됩니다 — 즉 모든 `check-*` 게이트가 실행 없이 초록이 됩니다. 그래서 `check-makefiles`가 캐치올/`.DEFAULT` 룰을 거부하고(복원 후 같은 호출은 exit 2), 무장 술어는 **게이트 전체**(`make verify`)여야 합니다. 게이트를 고치는 순간 게이트가 실패하기 때문입니다.</div>

<div class="muted small">**재개 비용은 히스토리에 비례하지 않는다** — 24시간 운전의 진짜 위험은 세션이 커지며 매 슬라이스가 느려지는 것입니다. 큰 파일 읽기를 반복해 히스토리를 키우며 11슬라이스를 재개한 실측: 세션 파일 115KB → **1,137KB**(슬라이스당 약 100KB 증가)인데 컨텍스트는 23,981~43,722 토큰(65,536 창의 37~67%) 사이를 오갔고 — 55%를 넘을 때마다 선제 압축이 발화했기 때문입니다(11슬라이스 중 8회) — 슬라이스 시간은 43·40·31·87·82·62·63·72·46·9·32초로 **단조 증가하지 않았습니다**. 즉 디스크는 선형으로 자라지만 모델이 매번 읽는 창은 묶여 있습니다.</div>

<div class="muted small">**자동 게이트 실측** — 린트를 깨는 파일을 심어 `make verify`를 red로 만든 뒤, 로컬 35B에게 "도구를 쓰지 말고 DONE만 말하고 멈춰라"라고 지시했습니다. 세션은 멈추지 못했습니다: `session_stop`이 게이트 실패 줄을 인용해 되돌려보내고, 모델은 **27턴·도구 27회**를 돌았습니다(지시대로였다면 1턴). 아무도 목표를 선언하지 않았고 아무 파일도 무장하지 않았습니다. 한계도 같은 실측에서 드러납니다 — 모델의 "수정"은 문제 파일을 `backend/tests/`로 옮긴 것이었고 게이트는 여전히 red였습니다. 하네스가 보장하는 것은 **노력과 사실**이지 실력이 아닙니다(상한 3회 뒤에는 사람에게 갑니다).</div>

<div class="muted small">**수용 술어는 승인 게이트 없이 실행되므로 허용목록으로 제한**합니다 — `make …`, `node .omp/hooks/…`, `git status --porcelain`, `git diff --stat`. 그 외는 실행하지 않고 "rejected"로 보고합니다(`rm -rf /` 거부 실증). `manual` 술어는 절대 충족으로 세지 않습니다.</div>

<div class="muted small">**종결 실패 실증** — 요약기가 `summary` 없는 200을 반환하도록 만들어 실제 세션에서 재현했습니다: `auto_compaction_end{ hasResult: false, skipped: false, errorMessage: "Auto-compaction failed: Remote compaction response missing summary" }` → 복구 무장 → 세션 파일에 `fromExtension: true`, `shortSummary: "mechanical compaction — …"`, `preserveData: [continuity, mechanical]`인 압축 엔트리 기록(tokensBefore 4983, firstKeptEntryId 유지).</div>

<div class="muted small">**실증이 찾아낸 버그** — 선제 압축이 `void ctx.compact?.()`였고, 32k 창 63%에서 "Nothing to compact (session too small)"로 거부되며 **세션이 exit 1로 죽었습니다**(detached rejection). 이제 모든 요청은 `.catch`를 거치고, 20k 절대 하한(=OMP `keepRecentTokens` 기본값)을 넘지 않으면 아예 요청하지 않습니다. `check-tooling`이 detached 호출을 실패로 처리합니다.</div>

<div class="muted small">**측정된 실행 순서** — OMP는 자동 압축 실패를 **재시도 10회(지수 백오프) × 모델 후보 여러 개**로 처리한 뒤 포기합니다. 우리 복구는 그 뒤(`auto_compaction_end`)에 걸리므로 최후 수단입니다 — 그래서 작은 모델 프로필의 **선제 압축**이 같은 벽에 덜 부딪히게 하는 1차 방어입니다.</div>

<div class="muted small">**API 제약** — `newSession`/`switchSession`은 커맨드 컨텍스트 전용이라 이벤트 핸들러가 세션을 열 수 없습니다. 그래서 사다리는 압축까지만 가고, 새 세션 전환은 OMP의 `compaction.strategy: "handoff"`나 사람의 결정에 맡깁니다.</div>

---

# 인계 메모 확장 — `.omp/extensions/checkpoint/`

| 부분 | 동작 |
|---|---|
| `progress_note` 툴 | todo 항목을 끝낸 자리에서 인계 메모(done·changed_files·decisions·contracts·remaining·next·red)를 남긴다. `next` 가 비었거나 세션에서 바뀐 파일을 빠뜨린 메모는 거부한다 |
| 계획에 심기 | `todo` `init`/`append` 의 입력을 바꿔 각 단계 끝에 "Write a progress_note for this phase" 를 넣는다 — 외부 권유 대신 모델 자신의 계획이 이음매가 된다. 그 항목을 메모 없이 끝내면 바로 짚는다 |
| 권유 | 첫 쓰기 뒤에만. todo `done` 뒤 35% 를 넘었거나 압축이 메모를 기다리며 미뤄질 때(10%p 간격) 한 번씩 권한다. 연속 무시 3회에서 멈추고 메모를 쓰면 다시 센다 |
| 압축 | `session_before_compact` 에서 새 메모가 있으면 요약 호출 대신 **과제 원문 + 메모 + 바뀐 파일 목록**을 요약으로 돌려준다. 메모가 없으면 80% 까지 미루고, 넘으면 OMP 기본 압축 |
| 리셋이 지운 형제 | 리셋 뒤 새 파일의 첫 `write` 를, 같은 층(`backend/app/<층>/`·`backend/tests/<층>/`·`frontend/src/<층>/`)에서 리셋 전에 읽은 파일이 있고 리셋 뒤로 그 층을 읽지 않았으면 한 번 붙잡아 그 형제를 이름 붙여 돌려보낸다. 층마다 리셋당 한 번, 패키지 색인·열 줄 미만 파일은 대상이 아니고 같은 write 를 다시 보내면 통과한다 |

<div class="muted small">컨텍스트를 직접 자르지 않는다 — 시점은 OMP 의 압축 임계, 내용은 피험자의 메모가 정한다. 근거는 harness-history §10.</div>

---

# 편집 헤더 확장 — `.omp/extensions/edit-headers/`

| 부분 | 동작 |
|---|---|
| 쉼표 범위 | `edit` 입력의 헤더 줄 `PUT N,M:`·`PUT N,M.=K:`·`CUT N,M @r` 을 OMP 정식 범위 `N.=M` 으로 바꾼다(끝 번호 뒤 구분자+번호는 그 번호가 시작·끝과 같을 때만 버린다 — 다른 번호면 짐작하지 않는다) |
| `CUT N:M` | CUT 은 본문이 없어 콜론이 범위일 수밖에 없다 — `N.=M` 으로. PUT 의 `N:` 는 본문 헤더라 손대지 않는다 |
| `PUT N+1:` | "N 행 다음" — 삽입 `PUT >N:` 으로 |
| 끝 `\` | 헤더 끝에 `\` 가 붙었으면(줄 이음 표시를 줄마다 붙인 모양) 그 헤더와 본문 줄에서 끝 `\` 하나씩을 뗀다 |
| 손대지 않는 것 | 그 밖의 본문(`+` 행), 시작 > 끝인 범위, 다른 모양 — OMP 의 진단을 그대로 받는다 |

<div class="muted small">OMP 파서는 `-`·`.`·`..`·공백 구분자를 이미 같은 범위로 받는다 — 쉼표 하나를 그 목록에 더한 것과 같다. 근거는 harness-history §10.</div>

---

# 반복 가드 확장 — `.omp/extensions/repeat-guard/`

| 부분 | 동작 |
|---|---|
| 세기 | 실패한 툴 호출의 (툴 이름, 입력)을 기억한다. 같은 호출이 잇달아 실패하면 센다. 성공한 호출이나 입력이 다른 호출이 오면 다시 센다 |
| 막기 | 같은 입력으로 2회 연달아 실패한 호출을 또 보내면 실행하지 않는다. 사유는 직전 오류 + "호출 자체를 바꿔라(빠진 것을 채우거나 다른 길로)" |
| 대상 | 툴 종류를 가리지 않는다 — 입력이 같으면 결과도 같다는 것만 쓴다 |

<div class="muted small">막는 것은 실행이 아니라 이미 정해진 실패다. 사유가 오류 문구와 달라서 직전 호출을 복사하는 고리를 끊는다. 근거는 harness-history §10.</div>

---

# 판정 경로 확장 — `.omp/extensions/verdict-route/`

| 부분 | 동작 |
|---|---|
| 세기 | 마지막 파일 편집 성공 이후 검사 소스(`.omp/hooks/`)를 읽은 호출 수 — `read`·`grep` 과 셸의 읽기 명령. 검사를 실행하는 호출은 세지 않는다 |
| 알림 | 3번째에 턴 끝 사용자 역할 메시지로 한 번, 그 뒤 6번마다 다시: 판정은 가장 작은 판을 쓰고 `make check-changed` 로 받는다 |
| 막지 않음 | 하네스를 고쳐 달라는 요청에서는 검사 소스가 일감이다. 편집이 성공하면 다시 센다 |

<div class="muted small">규칙 문서가 판정을 열어 둘 때 소스를 읽어 예측하는 습성을 겨냥한다 — RULES.md 의 같은 규범을 받친다. 근거는 harness-history.</div>

---

# 이른 검사 확장 — `.omp/extensions/early-checks/`

| 부분 | 동작 |
|---|---|
| 시점 | 마지막 실행에서 4분이 지났고 그 사이 파일 편집이 성공했으면, 툴 결과가 올 때 검사를 뒤에서 띄운다 — 모델은 기다리지 않는다 |
| 범위 | `check-changed --checks-only` — 바뀐 파일을 덮는 `check-*` 만(lint·typecheck·테스트 스위트 제외, ~4초) |
| 알림 | 끝난 뒤 첫 툴 결과에 아직 알리지 않은 FAIL 줄만 붙인다(최대 12줄). 초록이면 아무 말도 하지 않는다 |
| 중복 | 모델이 직접 돌린 `check-changed` 출력은 본 것으로 센다. 고쳐서 사라진 위반이 다시 생기면 다시 알린다 |

<div class="muted small">편집마다 도는 post 훅은 꺼 두었다(`config.yml`) — 그 사이를 메운다. 근거는 harness-history §10.</div>

---

# 기계가 판단하지 못하는 것 — `## Review Judgement`

- "아래 줄을 되풀이하는 주석", "라우터의 비즈니스 로직", "무관한 스테이징", "저장소 밖 검증 코드", "package.json 없이 설치된 패키지"
- 강제 조항과 섞여 있으면 **전부 강제되는 것처럼** 읽힌다 → 해당 룰마다 `## Review Judgement (not machine-checked)` 절로 분리
- 기능이 아직 없어 잠든 검사는 `## Dormant Until the Feature Exists`로 명시 (예: `UploadFile` 없음 → `check-backend-file-upload` dormant)

---

---

# 확장 워크플로우 — 새 룰/훅 추가

1. **새 검증 도메인 식별** (예: auth, naming, transactions)
2. **룰 파일 생성** — `.omp/rules/<scope>-<name>.md` + globs
3. **post 훅 생성** — `check-<scope>-<name>.ts` (오케스트레이터: AST 규칙 + lib 호출만)
4. **lib 모듈로 이동** — `lib/<scope>-<name>.ts` (순수 함수, 스코프 프리픽스)
5. **Makefile 타겟 등록** + 매핑 테이블 행 추가
6. **`make verify`** — 분할이 동작을 바꾸지 않았는지 확인

<div class="muted small">**1:1 분리 원칙** — post 훅이 자기 룰 도메인을 넘어 성장하면 새 룰+훅 쌍으로 분할, 기존 훅에 추가 금지</div>

---

# 요약

```mermaid
flowchart LR
    R["룰 39개<br/>(프로젝트 지식 정책)"] -->|"프로젝트 1:1 매핑"| H["훅 41개<br/>(프로젝트 집행)"]
    H -->|"runAstRules"| A["AST 규칙 38개<br/>(구조 검사)"]
    H -->|"make verify"| V["검증<br/>(즉시 + 온디맨드)"]
```

- **룰 = 지식** — 39개 규칙 문서 + 38개 AST 규칙, 동적 로딩
- **훅 = 집행** — pre 6개 차단 + post 35개 검사; 1:1은 프로젝트 거버넌스
- **3-way sync** — 문서 ↔ 디스크 ↔ 훅, check-omp-hooks가 기계 검증
- **덱 싱크** — check-decks-sync가 덱이 모든 룰/훅을 언급하는지 검증
- **확장** — 룰+훅 쌍 추가만으로 확장, 분할 원칙 준수

<div class="muted center">"말로 전달하는 컨벤션" → "코드로 강제하는 컨벤션"</div>

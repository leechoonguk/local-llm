---
marp: true
theme: einstein
paginate: true
header: "우리 하네스 (OMP) 소개"
footer: "FastAPI Standard — OMP Harness"
style: |
  section {
    font-size: 24px;
  }
  h1 {
    font-size: 1.8em;
  }
  h2 {
    font-size: 1.3em;
  }
  .columns {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2em;
  }
  .columns ul {
    margin-top: 0.5em;
  }
  .lead {
    text-align: center;
    font-size: 1.4em;
    font-weight: bold;
    margin-top: 1.5em;
  }
  .muted {
    font-size: 0.85em;
  }
  .center {
    text-align: center;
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

# 우리 하네스 (OMP) 소개

개발 워크플로우의 백본 — 규칙, 훅, 스킬, 도구

<div class="muted center">이 발표는 reveal.js로 제작되었습니다</div>

---

<!-- _class: lead -->

# 하네스란?

- **개발 워크플로우의 백본** — 모든 세션에 영향을 주는 기반 시스템
- 코드 품질을 **규칙으로 강제**하고, 실수를 **훅으로 차단**
- 문서·설정·도구가 **한 곳(`.omp/`)에 모여** 일관된 컨벤션 유지
- "이렇게 하면 안 돼"를 **말로 전달**하는 대신 **자동으로 검사**

---

# 프로젝트 구조

FastAPI + React 모노레포

<div class="columns">

<div>

## Backend

- **FastAPI** + SQLAlchemy 2.0 (async)
- **Alembic** 마이그레이션
- **Pydantic 2** 스키마
- **APScheduler** 배치 작업
- Python ≥ 3.13, uv 관리

</div>

<div>

## Frontend

- **Vite** + React + TypeScript
- 컴포넌트 기반 UI
- ESLint + 타입 체크

<div class="muted" style="margin-top:1.5em">하네스는 이 두 영역의 컨벤션을 모두 관리합니다</div>

</div>

</div>

---

# 하네스의 심장: `.omp/`

```text
.omp/
├── AGENTS.md          # 프로젝트 가이드 (항상 로드)
├── RULES.md           # 고정 규칙 (Session Safety 등)
├── rules/             # 도메인 규칙 17개 (동적 로드)
├── ast-grep/          # rules/ (AST 패턴 규칙 38개) + tests/ (규칙별 실증 케이스)
├── extensions/        # 자동 로드되는 세션 확장 (continuity — 압축 복구·루프 승급·세션 상태)
├── hooks/             # pre/post 이벤트 훅
├── skills/            # 스킬 (slidev 등)
├── config.yml         # 프로젝트 설정
├── mcp.json           # MCP 서버 (context7)
└── lsp.json           # 언어 서버 (pyright, ruff, tsserver)
```

---

# 규칙 시스템 (`rules/`)

<div class="columns">

<div>

- **동적 로드** — 세션 시작 시 name + globs + description만 주입
- 내용은 `rule://<name>`으로 **필요할 때만** 읽음
- 도메인별 규칙:
  - `backend-domain`, `backend-service`
  - `backend-batch`, `backend-auth`
  - `frontend-code-conventions`
  - `omp-hooks`, `omp-ast-rules`

</div>

<div>

## AST 규칙 (`ast-grep/rules/`)

- **구조 기반 검사** — 텍스트가 아닌 AST 패턴 매칭
- 카테고리별 20개:
  - `naming/` — 변수명, 저장소 접근
  - `domain/` — 서비스 메서드, 트랜잭션
  - `router/` — 인증, 응답 모델
  - `model/` — ID 표준, 필드 패턴
  - `environment/` — 하드코딩 금지

</div>

</div>

---

# Hooks — 이벤트 인터셉터

<div class="columns">

<div>

## Pre (실행 전 차단)

- `strict-command-routing` — 명령 라우팅 강제
- `strict-backend-app-structure`
- `strict-backend-migrations`
- `strict-no-subagents`

</div>

<div>

## Post (실행 후 검사)

- `check-omp-hooks` — 훅 자체의 무결성
- `check-backend-*` — 도메인/네이밍/API/인증/배치
- `check-frontend-code`
- `check-environment` — 하드코딩 방지
- `check-verify` — 검증 강제

</div>

</div>

---

# MCP & LSP

<div class="columns">

<div>

## MCP (Model Context Protocol)

- **context7** — 라이브러리 공식 문서 조회
- 새 패턴 적용 전에 항상 최신 문서 확인
- `xd://mcp__context_query_docs`로 접근

</div>

<div>

## LSP (Language Server)

- **pyright** — Python 타입 체크
- **ruff** — 린트/포맷
- **typescript-language-server** — TS/React
- **vscode-json-language-server** — JSON 설정

</div>

</div>

---

# Skills — 역량 팩

<div class="columns">

<div>

- `<root>/skills/<name>/SKILL.md` 레이아웃
- 시스템 프롬프트에 **name + description**만 노출
- 내용은 `skill://<name>`으로 **온디맨드 로드**
- `/skill:<name>` 슬래시 명령으로 직접 호출 가능

</div>

<div>

## 현재 스킬

- **slidev** — HTML 발표 자료 제작
  - Markdown + Vue 컴포넌트
  - 코드 하이라이트, 애니메이션
  - PDF/PPTX 내보내기

<div class="muted" style="margin-top:1.5em">이 발표는 reveal.js로 제작되었습니다</div>

</div>

</div>

---

# 설정 우선순위

```text
내장 기본값  ←  전역 설정(~/.omp/agent/config.yml)
            ←  프로젝트 설정(.omp/config.yml)
            ←  CLI 오버레이(--config)
            ←  런타임 오버라이드(--model 등)
```

<div class="muted">**객체는 딥머지, 배열은 교체** — 가장 흔한 함정</div>

---

<!-- _class: lead -->

# 하네스가 주는 것

- **일관성** — 모든 세션이 같은 컨벤션
- **자동 검증** — 실수를 훅이 차단
- **문서화된 지식** — 규칙·스킬로 재사용
- **확장성** — 규칙/훅/스킬 추가만으로 확장

<div class="muted center">"말로 전달하는 컨벤션" → "코드로 강제하는 컨벤션"</div>

---

<!-- _class: lead -->

# 감사합니다

<div class="muted center">이 발표는 reveal.js로 제작되었습니다</div>

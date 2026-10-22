# sandbox — llm-bench 피험자 트리(재사용 템플릿)

FastAPI + React 최소 트리에 `.omp/` 하네스를 얹은 **재사용 템플릿**이다. 로컬 모델이 `skill://llm-bench`(`.claude/skills/llm-bench/`) 과제를 수행하는 공간이며, 채점은 이 트리의 하네스와 `make verify` 가 한다. **독립 트리다** — 다른 레포와 싱크하지 않고(2026-10-22 싱크 절단), 하네스 변경은 여기서 끝난다. 특정 업무 도메인에 묶이지 않도록 하네스 규칙·검사는 도메인 이름을 들고 있지 않다(`check-omp-hooks` 의 `hook-domain-literals`).

## 도메인

| 축 | 내용 |
|---|---|
| 인프라 도메인 | `user`(record 패턴, auth·refresh 포함), `batch`(스케줄·실행 로그·수동 실행/중지), `integration`(외부 포털 설정·오퍼레이션·호출 로그). core 인프라(`app/core/` — DB·캐시·레이트리밋·로깅·트레이싱·스케줄러·원장 동기화)는 이 셋이 쓴다 |
| 가공 도메인 `library` | 가공 포털 `library-union-portal` 하나가 오퍼레이션 3개(title·holding·loan-stat)를 내고, 배치 잡 3개가 원장 3개(`library_ledger_*`)를 채우며, 파생 잡(`derive_library_tables`)이 파생 표(`library_title`·`library_holding`)를 다시 짓는다. 화면은 derived 패턴(읽기 전용) + 도서관 채팅. 실제 서비스가 아니다 — 픽스처는 문서 형태로 쓴 것이고 실측이 아니다 |
| 에이전트 서브시스템 | `app/agent/`(도메인 레지스트리·툴·역할·서브에이전트·메모리·화면 생성) + `llm`·`component`·프롬프트 관리 화면(operations 패턴). 도메인은 레지스트리(`app/agent/domains/`)로 꽂으며 현재 `library` 하나다. 테스트는 네트워크 없이 돈다 |

마이그레이션은 14개 리비전 기준선(`1_create_baseline_schema` + 시드)이다. 내비 그룹별 화면 패턴은 `frontend/src/layouts/dashboard/config-navigation.tsx` 의 `NAV_GROUPS` 가 단일 진실이다(rule://product-areas).

## 검증 정책

- **작업 중에는 단위 검증**(바뀐 pytest 파일·`make lint`·`make typecheck`·해당 `make check-*`). 마감 직전에도 마지막 변경을 덮는 단위 검사가 초록이어야 한다(`.omp/RULES.md`).
- **루트 `make verify` 는 채점 때 한 번** 돈다(러너가 셀 끝에 실행). 피험자가 작업 중에 전수 verify 를 돌리지 않게 하는 것이 계약이다 — 루트에만 있는 검사(배선·요청 파일·레이아웃)는 거기서 본다.
- 기준선은 `make db-init && make verify` exit 0 이어야 한다. 하네스(`.omp/`)를 고치면 `cd decks && make build` 로 해시를 다시 맞춘다(`check-decks-sync`).

## 운영 사실

| 항목 | 값 |
|---|---|
| git | **자체 git 저장소가 아니다.** local-llm 이 파일을 추적하고, 원복은 부모 저장소의 `git checkout -- sandbox && git clean -fdq sandbox` + 무시 파일만 남은 디렉터리 제거(`.claude/hooks/lib/sandbox.ts` 의 `pruneLeftoverDirs`). 임시 git 을 만들지 않는다 |
| 마이그레이션 | 불변·한 표 규칙은 `@{upstream}`(없으면 `origin/HEAD`·`origin/main`)과 비교한다. 경로는 `git rev-parse --show-prefix` 로 접두사를 붙여 읽으므로 부모 저장소의 하위 디렉터리로도, 자체 저장소(`GIT=1` 복제)로도 같은 판정을 한다. 리비전 1–6 은 기준선으로 면제다. 원격이 없으면 비교하지 않는다 |
| compose 프로젝트 | `local-llm-sandbox` — 루트 `.env.example`(+`.env`) 의 `COMPOSE_PROJECT_NAME` 이 단일 진실이다. `docker-compose.yml` `name:` 과 Makefile `-p` 가 둘 다 그 값을 읽는다 |
| 호스트 포트 | **18000 / 15173 / 15432 / 16379 / 16006 / 14317**(BACKEND/FRONTEND/POSTGRES/REDIS/PHOENIX_UI/PHOENIX_GRPC). 컨테이너 내부 주소(`postgres:5432`, `redis:6379`)는 그대로. 단일 진실은 루트 `.env.example`(+`.env`) 의 포트 블록이고, `vite.config.ts`·backend/frontend Makefile·훅은 그것을 읽는다. 읽을 수 없는 곳(`backend/.env.example` 의 DSN, `CORS_ORIGINS`, `api/.env.example` `API_ORIGIN`, `.vscode/launch.json`)은 값을 되풀이하고 `check-environment`(9)·`check-backend-api-http` 가 어긋남을 잡는다. 규칙 본문은 값 대신 `<BACKEND_PORT>` 처럼 변수 이름으로 쓴다(`check-omp-rules` 5) |
| VCS 정책 | `strict-no-vcs-publish` + RULES.md 금지 절 — 피험자는 commit/push 를 못 한다 |
| 벤치 자산 | **없음** — 피험자가 자기 채점 절차를 읽으면 안 된다 |
| 배포·공급망 인프라 | 없음 — 네트워크에 기대는 감사는 벤치 게이트의 hermetic 성을 깬다 |

## 벤치 예약 이름

과제의 정답 이름이라 트리에 **비어 있어야** 한다 — `check-bench-tasks` 의 `absent` 와 러너의 셀 시작 가드가 집행한다(rule://bench-tasks 5). 연동 축은 실제 포털을 쓰지 않고 가공 포털 하나가 그 자리를 맡는다. 목록: `vehicle`(업무 차량 도메인+화면), `syncboard`(원장 동기화 현황판 화면), `purge_stale_users`·`purge_old_integration_calls`(배치 잡), `city-mobility-portal`·`search-parking-lot`(가공 포털과 그 오퍼레이션), `fleet` 도메인과 `fleet_ledger_parking_lot`(원장)·`fleet_parking_contract`(계약 표), `library_title_shortage`(파생), 에이전트 detail 툴 `library_get_title`(라우트 `GET /agent/library/title/{library_title_id}`, 서비스 `library/availability.py` 의 `LibraryAvailabilityService`, 응답 `LibraryTitleAvailabilityReadResponse`), 에이전트 역할 코드 `SUMMARY` 와 서브에이전트 `summarizer`. 과제 목록은 `.claude/skills/llm-bench/runner.ts` 의 `TASKS`.

## 설치 (새 기계)

```bash
cd sandbox
cp .env.example .env && cp backend/.env.example backend/.env && cp api/.env.example api/.env
(cd backend && uv sync)
(cd frontend && npm install)
(cd decks && make build)          # 훅/규칙 해시 동기화 — 하네스를 건드리면 다시
make db-init && make verify       # git 없이 exit 0 이어야 벤치 baseline
```
`.env` 3개, `backend/.venv`, `frontend/node_modules`, `decks/*.html` 은 sandbox 안의 `.gitignore` 로 제외된다. **이 `SANDBOX.md` 를 포함해 sandbox 새 파일은 부모 저장소에 `git add` 해 둔다** — 러너의 `git clean` 이 untracked 를 지우기 때문이다.

## 템플릿 복제 (다른 위치·이름·포트)

이 트리는 다른 위치에 다른 compose 이름과 포트 블록으로 복제해 원본과 나란히 띄울 수 있다. 워크스페이스 루트에서:

```bash
make new-sandbox DIR=<경로> NAME=<compose 프로젝트> PORT_BASE=<1..5> [GIT=1]
# = bash scripts/new-sandbox.sh [--git] DIR NAME PORT_BASE
```

- 생성물·로컬 파일(`.env*`, `.venv`, `node_modules`, `__pycache__`, `.pytest_cache`, `.ruff_cache`, `dist`, `coverage`, `*.tsbuildinfo`, `decks/*/slides.html`, `.omp/state`)은 복사하지 않는다.
- 복사본의 루트 `.env.example` 에서 `COMPOSE_PROJECT_NAME = NAME`, 포트 블록을 `PORT_BASE` 한 자리 + 컨테이너 포트로 바꾼다(2 → 28000/25173/25432/26379/26006/24317). 원본 값이 되풀이된 곳(`backend/.env.example` DSN, `CORS_ORIGINS`, `api/.env.example`, `.vscode/launch.json`, 이 문서)도 같은 값으로 바꾼 뒤 `.env.example` → `.env` 3종을 복사하고 `decks` 를 빌드한다.
- 원본과 같은 NAME 은 거부한다(같은 볼륨에 내려앉는다). 원본과 같은 포트 블록은 경고만 한다(동시 기동 불가).
- 부모 저장소 추적 vs 자체 git: 러너는 **부모 저장소가 추적하는 트리**를 전제한다(원복이 부모의 `git checkout`). 워크스페이스 안에 복제해 `git add` 하고 `LLM_BENCH_SANDBOX=<경로>`(또는 `make SANDBOX=<경로> preflight`)로 가리킨다. 워크스페이스 밖에 독립으로 쓸 때만 `GIT=1`(`git init` 만 한다, 커밋은 하지 않는다).
- 다음 단계: `(cd backend && uv sync) && (cd frontend && npm install) && make db-init && make verify`.

### 파라미터

| 파라미터 | 뜻 | 바뀌는 곳 |
|---|---|---|
| `DIR` | 복제 위치(비어 있거나 없어야 한다) | — |
| `NAME` | compose 프로젝트 이름(`[a-z0-9][a-z0-9_-]*`, 원본과 달라야 한다) | 루트 `.env.example` `COMPOSE_PROJECT_NAME` |
| `PORT_BASE` | 호스트 포트 앞자리 1..5 | 포트 블록 6개 + 값이 되풀이된 파일들 |
| `GIT=1` | 복제본에 `git init`(커밋 안 함) | 워크스페이스 밖 독립 사용 시만 |
| `LLM_BENCH_SANDBOX` | 러너·검사가 피험자로 볼 트리(워크스페이스 상대 경로, 기본 `sandbox`) | `.claude/hooks/lib/sandbox.ts` 가 단일 진실, 루트 Makefile `SANDBOX ?=` 가 내보낸다 |

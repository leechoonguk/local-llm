# sandbox — llm-bench 피험자 트리

**batch·user·integration** 도메인 + auth·health + core 인프라 + `.omp/` 하네스 + frontend 로 된 최소 FastAPI 트리다. 로컬 모델이 `skill://llm-bench`(`.claude/skills/llm-bench/`) 과제를 수행하는 공간이며, 채점은 이 트리의 하네스와 `make verify` 가 한다. **독립 트리다** — 다른 레포와 싱크하지 않고, 하네스 변경은 여기서 끝난다.

## 운영 사실

| 항목 | 값 |
|---|---|
| git | **git 저장소 아님.** local-llm 이 파일을 추적하고, 원복은 부모 저장소의 `git checkout -- sandbox && git clean -fdq sandbox`. 임시 git 을 만들지 않는다 |
| 마이그레이션 | **git 없이 `make verify` 통과** — 마이그레이션 불변 규칙(`@{upstream}`)이 git 부재 시 전부 "unpushed"로 보고 현행 레이아웃 규칙을 강제하므로, 남는 마이그레이션이 전부 그 규칙을 통과해야 한다 |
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

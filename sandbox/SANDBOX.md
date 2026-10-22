# sandbox — llm-bench 피험자 트리

**batch·user·integration** 도메인 + auth·health + core 인프라 + `.omp/` 하네스 + frontend 로 된 최소 FastAPI 트리다. 로컬 모델이 `skill://llm-bench`(`.claude/skills/llm-bench/`) 과제를 수행하는 공간이며, 채점은 이 트리의 하네스와 `make verify` 가 한다. **독립 트리다** — 다른 레포와 싱크하지 않고, 하네스 변경은 여기서 끝난다.

## 운영 사실

| 항목 | 값 |
|---|---|
| git | **git 저장소 아님.** local-llm 이 파일을 추적하고, 원복은 부모 저장소의 `git checkout -- sandbox && git clean -fdq sandbox`. 임시 git 을 만들지 않는다 |
| 마이그레이션 | **git 없이 `make verify` 통과** — 마이그레이션 불변 규칙(`@{upstream}`)이 git 부재 시 전부 "unpushed"로 보고 현행 레이아웃 규칙을 강제하므로, 남는 마이그레이션이 전부 그 규칙을 통과해야 한다 |
| compose 프로젝트 | `local-llm-sandbox` |
| 호스트 포트 | **18000 / 15173 / 15432 / 16379 / 16006 / 14317**. 컨테이너 내부 주소(`postgres:5432`, `redis:6379`)는 그대로. 값은 `.env.example`(+`.env`), `backend/.env.example`, `api/.env.example`, `docker-compose.yml`, `.vscode/launch.json` 에만 있고 코드·훅·규칙은 env 를 읽는다 |
| VCS 정책 | `strict-no-vcs-publish` + RULES.md 금지 절 — 피험자는 commit/push 를 못 한다 |
| 벤치 자산 | **없음** — 피험자가 자기 채점 절차를 읽으면 안 된다 |
| 배포·공급망 인프라 | 없음 — 네트워크에 기대는 감사는 벤치 게이트의 hermetic 성을 깬다 |

## 벤치 예약 이름

과제의 정답 이름이라 트리에 **비어 있어야** 한다 — `check-bench-tasks` 의 `absent` 와 러너의 셀 시작 가드가 집행한다(rule://bench-tasks 5). 연동 축은 실제 포털을 쓰지 않고 가공 포털 하나가 그 자리를 맡는다. 목록: `vehicle`(업무 차량 도메인+화면), `syncboard`(원장 동기화 현황판 화면), `purge_stale_users`·`purge_old_integration_calls`(배치 잡), `city-mobility-portal`·`search-parking-lot`(가공 포털과 그 오퍼레이션), `fleet` 도메인과 `fleet_ledger_parking_lot`(원장)·`fleet_parking_contract`(계약 표), `food_barcode_conflict`(파생). 과제 목록은 `.claude/skills/llm-bench/runner.ts` 의 `TASKS`.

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

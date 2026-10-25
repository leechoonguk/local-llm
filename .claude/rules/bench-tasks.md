---
paths:
  - ".claude/skills/llm-bench/runner.ts"
  - ".claude/skills/llm-bench/tasks/**"
  - ".claude/skills/llm-bench/reference/**"
---

# 벤치 과제의 모양과 이름

과제를 새로 만들거나 고칠 때 지키는 계약 — `make check-bench-tasks` 가 아래 1~7 을 기계로 확인한다.

## 1. 모든 과제는 같은 모양이다: 없는 것을 더한다 (`shape: "greenfield"`)

피험자는 **동작하는 저장소에 새 기능을 추가**한다. 시작 시점의 트리는 게이트가 초록이고, 과제가 요구하는
산출물은 하나도 없다. 다른 모양(예: 정답을 지우고 재현시키기)을 도입하지 않는다.

한 번 그렇게 만들어 봤고 두 가지가 무너졌다.

- **채점이 뒤집힌다.** 지운 자리를 `git status` 로 세면 아무것도 안 한 피험자가 만점을 받고, 정답을 정확히
  복원한 피험자가 0점을 받는다. 실제로 `writes: 0` 인 만점 행이 기록에 셋 남았다.
- **지름길이 생긴다.** 정답이 히스토리에 있으므로 `git checkout HEAD -- <경로>` 한 줄이면 과제가 끝난다.
  가드로 막을 수는 있지만, 애초에 지울 것이 없으면 막을 것도 없다.

## 2. 정답은 피험자 트리에 두지 않는다

정답이 `sandbox/` 안에 있으면 그것은 정답이 아니라 **기준선의 일부**이고, 과제는 성립하지 않는다.

도려내기 모양은 2026-09-24 에 은퇴했다(`integration`) — 러너의 역패치 기계도 함께 지웠다. 모든 과제가
발명이면 피험자 트리에는 정답이 애초에 없고, 남는 일은 그 부재를 확인하는 것뿐이다(아래 5).

`reference/` 는 같은 날 **다른 용도로** 되살아났다: 과제를 한 번 직접 풀어 본 **레퍼런스 정답**이
`reference/answers/<task>/` 에, 그 실측이 `reference/<task>.manifest.json` 에 있다. 이것은 피험자에게
숨겨진 정답이 아니라 과제의 **완수 가능성 증명**이자 `expect` 의 출처다 — 추정으로 둔 산출물 수가
실측과 달랐던 적이 두 번 있었고, 완수하면 게이트가 빨개지는 과제도 한 번 있었다.

## 3. 과제는 이름으로 부른다

`rest`, `integration`, `agent-tool` 처럼 **무엇을 만드는지**로 부른다(하이픈 이름은 `TASKS` 에 따옴표 키로 적는다). `mode: "A"|"B"` 같은 글자는 쓰지 않는다 — 그 글자는
과제에 대해 아무것도 말해 주지 않아서, 읽는 사람이 매번 어느 쪽이 무엇인지 다시 확인해야 한다. 기록·러너·
스킬 어디서도 "Mode A/B" 어휘를 쓰지 않는다.

## 4. 기대 산출물 수는 매니페스트와 일치한다

`reference/<ref>.manifest.json` 을 가진 과제는 `expect` 가 `added.length + modified.length` 와 같아야 한다.
어긋나면 채점이 조용히 다른 것을 재게 된다.

## 5. 정답의 부재를 기계가 확인한다 (`absent`)

과제마다 `absent: [...]` 에 **그 과제의 정답을 대표하는 경로**를 적는다. `make check-bench-tasks` 가
그 경로들이 피험자 트리에 없음을 전수로 확인하고, 러너도 셀을 띄우기 전에 같은 것을 본다.

매니페스트를 가진 과제(`integration`)는 `added` 목록으로도 같은 판정을 받지만, **발명 과제는 그 장치가
없었다** — 정답이 트리에 들어와도 그것을 확인하는 검사가 하나도 없었다.

정답 이름은 **예약**이다. 트리에 같은 이름의 기능이 생기면 정답이 기준선이 되고 과제는 죽는다. 그래서 예약
이름은 `sandbox/SANDBOX.md` 의 "벤치 예약 이름" 에 적어 두고, 벤치 전용 도메인은 제품이 만들 법하지 않은
것으로 고른다 — 실사용 가능성이 있는 이름(`notice` 가 그랬다)은 과제로 쓰지 않는다.

## 6. 선언한 레퍼런스는 캡처돼 있다

`reference: "<ref>"` 를 적은 과제는 `reference/<ref>.manifest.json` 이 있어야 한다. 없으면 `expect` 는 계획값이고
완수 가능성은 증명되지 않았다 — `check-bench-tasks` 가 "reference not captured yet" 으로 빨갛게 두고, 러너는
그 과제의 실셀을 거부한다(dry-run 만 허용). 2026-10-23 식품 기준선 삭제로 옛 정답 다섯을 지우고 과제 일곱을
재정의한 뒤가 이 상태다 — 풀어서 캡처하기 전까지 빨간 것이 정직한 상태다.

캡처는 손으로 하지 않는다: 피험자 트리에서 과제를 푼 뒤
`make capture-reference TASK=<name> ARGS="--verify --update-expect --revert"`
(`.claude/skills/llm-bench/capture-reference.ts`, 먼저 `ARGS=--dry-run`). 피험자 트리의 git 변경을 신규·수정으로
나눠 `reference/answers/<ref>/`·`modified.patch`·매니페스트를 쓰고, 하네스 변경·기준선 삭제·`absent` 누락·
스펙 표에 없는 파일이 있으면 거부한다.

## 7. 프롬프트의 형제 경로는 실재한다

러너 프롬프트가 `backend/…`·`frontend/…`·`api/…`·`.omp/…` 로 적은 경로는 정답 경로(`absent`, 매니페스트
`added`)가 아니면 피험자 트리에 있어야 한다. 기준선이 바뀌면 형제 경로가 조용히 허공을 가리킨다 — 2026-10-23
식품 삭제 뒤 다섯 과제의 형제 경로가 전부 그랬다. 체인 단계 프롬프트(`steps:`, `BENCH_CHAIN=1`)의 경로도 같은 계약이다.

## 새 과제를 추가할 때

1. `sandbox/` 가 그 기능 **없이** 초록인지 확인한다(`cd sandbox && make verify`).
2. 브리핑(`tasks/<name>_spec.md`)에 **이름으로 파생되는 식별자**를 명시한다. 산출물 이름이 어떤 문자열에서
   파생된다면 그 문자열은 브리핑에 있어야 한다 — 트리에서 유추하게 두면 과제가 이름 맞히기가 된다.
3. **과제를 한 번 직접 푼다.** 게이트가 초록이 되는 것을 보고, `make capture-reference TASK=<name>` 으로
   만진 파일을 `reference/answers/<name>/` 로 추출하고 `reference/<name>.manifest.json` 에 실측(신규·수정·게이트
   결과, `--notes` 로 걸린 함정)을 적는다. `expect` 는 그 합이다(`--update-expect`) — 추정으로 두지 않는다.
4. `absent` 에 정답의 대표 경로를 적고, 그 이름을 `sandbox/SANDBOX.md` 의 예약 목록에 더한다.
5. `make check-bench-tasks` 와 `make preflight` 로 확인한다.

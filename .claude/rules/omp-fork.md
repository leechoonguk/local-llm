---
paths:
  - "omp/fork.env"
  - ".claude/hooks/lib/omp-fork.ts"
  - ".claude/skills/llm-bench/runner.ts"
---

# omp 포크 (oh-my-pi 설치 채널)

벤치 셀은 upstream 설치판 omp(`~/.bun/bin/omp`)가 아니라 **oh-my-pi 포크의 릴리스**로 돈다. 피험자 하네스(`sandbox/.omp/config.yml`)가 포크 전용 키를 켜는데, upstream 바이너리는 모르는 키를 조용히 무시하기 때문이다. 검사: `make check-omp-fork`.

## 단일 진실
- 셀의 omp = `omp/fork.env` 의 `OMP_BIN`(기본 `~/.local/bin/omp-local`), 포크 위치 = `OMP_FORK_DIR`. 러너는 `lib/omp-fork.ts` `resolveOmpBin` 으로만 정한다 — env `OMP_BIN` 은 셀 하나를 다른 바이너리로 비교할 때의 덮어쓰기다(`OMP_BIN=omp` = upstream 설치판).
- 행은 `omp_bin`·`omp_version`·`omp_rev`(바이너리 옆 `omp.rev` 의 base 태그·HEAD)를 남긴다. `omp_rev: null` 은 출처를 모르는 바이너리다.

## 포크 쪽 구조 (`$OMP_FORK_DIR`, `make help`)
- 브랜치 `local/<upstream 버전>` = upstream 태그 + 옵트인 패치의 **선형 스택**. 패치 커밋은 제목에 백틱 설정 키, 기본값 off, `*.test.ts` + `docs/` 동반 — `make contract` 가 강제한다. 키·테스트는 포크 Makefile `FORK_KEYS`·`FORK_TESTS` 에 적는다.
- 설치는 버전별 사본: `~/.local/share/omp-local/releases/<버전>-<sha>/{omp,omp.rev}`, `current`·`previous` 심링크, `~/.local/bin/omp-local` → `current/omp`. 설치판 omp 는 건드리지 않는다.
- **앱 이름**: 포크 바이너리는 자기 이름 `omp-local`(포크 Makefile `APP_NAME`, 빌드 define `PI_FORK_APP_NAME`)로 돈다 — 사용법 문구·`--version` 배너(`omp-local/<버전>`)·프로세스 제목이 설치판과 갈리고, `update`·시작 시 업데이트 확인은 거부한다(upstream 바이너리로 덮이지 않게). 설정 루트는 그대로 `~/.omp`·프로젝트 `.omp/` 를 공유한다(모델 설정·피험자 하네스). 출처 `omp.rev` 의 `app=` 이 그 이름이다.

## 절차
1. **패치 추가·수정** — 포크에서 커밋 → `make verify`(contract·포크 테스트·typecheck·빌드 출처 대조) → `make release`. 검증: `make installed` 의 rev 가 새 HEAD, 이 레포 `make check-omp-fork` 초록.
2. **upstream 새 태그 따라가기** — `make status` 로 새 태그 확인 → `make sync TAG=vX.Y.Z`(새 브랜치 `local/X.Y.Z`, `rebase --onto`, 이어서 install·build·verify). 충돌은 패치 단위로 해결하고 `git rebase --continue` → `make install verify`. 검증: `make contract` 의 base 가 새 태그. 그다음 `make release` 후 `make smoke`, 푸시는 사용자 승인 후 `make push`.
3. **되돌리기** — `make rollback`(current ↔ previous). 검증: `make installed`. 포크 HEAD 와 달라지므로 `make check-omp-fork` 가 빨갛다 — 원인 패치를 고쳐 다시 릴리스할 때까지의 표시다.
4. 빌드·릴리스는 셀이 도는 중에도 안전하다(셀은 이전 사본의 inode 를 쥔다). 단 같은 캠페인의 셀은 한 릴리스로 돌린다 — 캠페인 중간에 `release` 하지 않는다.

## 금지
- 러너에서 `process.env.OMP_BIN` 을 직접 읽기, PATH 의 `omp` 로 조용히 떨어지기.
- 셀 프로세스를 `^omp -p` 같은 이름 고정 패턴으로 찾기 — 셀은 OMP_BIN 경로로 뜬다. `lib/omp-fork.ts` `CELL_PGREP` 를 쓴다(Makefile 은 같은 리터럴).
- 포크 HEAD 와 다른(릴리스하지 않은) 패치 상태로 캠페인 발진 — `make preflight` 가 이 검사를 포함한 verify 를 돈다.

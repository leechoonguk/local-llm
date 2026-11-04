---
paths:
  - "omp/ompx.env"
  - ".claude/hooks/lib/ompx.ts"
  - ".claude/skills/llm-bench/runner.ts"
---

# omp 포크 (oh-my-pi 소스 빌드 `ompx`)

벤치 셀은 upstream 설치판 omp(`~/.bun/bin/omp`)가 아니라 **oh-my-pi 포크를 소스로 빌드한 `ompx`** 로 돈다. 피험자 하네스(`sandbox/.omp/config.yml`)가 포크 전용 키를 켜는데, upstream 바이너리는 모르는 키를 조용히 무시하기 때문이다. 검사: `make check-ompx`.

## 단일 진실
- 셀의 omp = `omp/ompx.env` 의 `OMP_BIN`(기본 `~/.local/bin/ompx`), 포크 위치 = `OMPX_SOURCE_DIR`. 러너는 `lib/ompx.ts` `resolveOmpBin` 으로만 정한다 — env `OMP_BIN` 은 셀 하나를 다른 바이너리로 비교할 때의 덮어쓰기다(`OMP_BIN=omp` = upstream 설치판).
- 행은 `omp_bin`·`omp_version`(`ompx/<버전>`)·`omp_rev`(`<HEAD>@<upstream 머지 지점>`, 바이너리 옆 `ompx.rev`)를 남긴다. `omp_rev: null` 은 출처를 모르는 바이너리다.

## 포크 쪽 구조 (`$OMPX_SOURCE_DIR`, `make help`)
- 브랜치는 `main` 하나다. 우리 패치는 `upstream/main..HEAD` 의 머지 아닌 커밋이고, upstream 은 머지로 따라간다(태그별 브랜치·rebase 없음). 패치 커밋은 제목에 백틱 설정 키(또는 빌드 define), 기본값 off, `*.test.ts` + `docs/` 동반 — `make contract` 가 강제한다. 키·테스트는 포크 Makefile `FORK_KEYS`·`FORK_DEFINES`·`FORK_TESTS` 에 적는다.
- 설치본은 하나다: `~/.local/share/ompx/{ompx,ompx.rev}`, `~/.local/bin/ompx` → 그 사본. 버전별 사본·rollback 은 두지 않는다 — 되돌리기는 git(원하는 커밋에서 `make install`). 설치판 omp 는 건드리지 않는다.
- **앱 이름**: 바이너리는 자기 이름 `ompx`(포크 Makefile `APP_NAME`, 빌드 define `PI_FORK_APP_NAME`)로 돈다 — 사용법 문구·`--version` 배너·프로세스 제목이 설치판과 갈리고, `update`·시작 시 업데이트 확인은 거부한다(upstream 바이너리로 덮이지 않게). 설정 루트는 그대로 `~/.omp`·프로젝트 `.omp/` 를 공유한다(모델 설정·피험자 하네스). 출처 `ompx.rev` 의 `app=` 이 그 이름이다.

## 절차
1. **패치 추가·수정** — 포크에서 커밋 → `make install`(contract·포크 테스트·typecheck·빌드 출처 대조 후 설치). 검증: `make installed` 의 head 가 새 HEAD, 이 레포 `make check-ompx` 초록.
2. **upstream 따라가기** — `make status` 로 머지하지 않은 upstream 커밋 수 확인 → `make merge`(머지 후 deps·build·verify). 충돌은 해결 후 `git commit` → `make deps install`. 그다음 `make smoke`, 푸시는 사용자 승인 후 `make push`.
3. 빌드·설치는 셀이 도는 중에도 안전하다(설치는 새 inode 로 교체 — 셀은 옛 사본으로 끝난다). 단 같은 캠페인의 셀은 한 빌드로 돌린다 — 캠페인 중간에 `install` 하지 않는다.

## 금지
- 러너에서 `process.env.OMP_BIN` 을 직접 읽기, PATH 의 `omp` 로 조용히 떨어지기.
- 셀 프로세스를 `^omp -p` 같은 이름 고정 패턴으로 찾기 — 셀은 OMP_BIN 경로로 뜬다. `lib/ompx.ts` `CELL_PGREP` 를 쓴다(Makefile `bake` 는 같은 리터럴). 피험자 트리를 지키는 가드(러너·preflight·하네스 편집·과제 검사)는 `liveCellPids(sandbox)` — 작업 디렉터리가 트리 안인 셀만 본다(다른 레포의 `omp -p` 는 셀이 아니다).
- 포크 HEAD 와 다른(설치하지 않은) 패치 상태로 캠페인 발진 — `make preflight` 가 이 검사를 포함한 verify 를 돈다.

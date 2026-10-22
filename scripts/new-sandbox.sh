#!/usr/bin/env bash
# new-sandbox.sh — 피험자 트리(sandbox/)를 다른 위치·compose 이름·포트 블록으로 복제한다.
#
#   bash scripts/new-sandbox.sh [--git] DIR NAME PORT_BASE
#   make new-sandbox DIR=<경로> NAME=<compose 프로젝트> PORT_BASE=<1..5> [GIT=1]
#
# 원본은 $LLM_BENCH_SANDBOX(기본 sandbox, .claude/hooks/lib/sandbox.ts 와 같은 규칙)다.
# 단일 진실은 원본 루트 .env.example 의 COMPOSE_PROJECT_NAME + 포트 블록 6개이고, 이 스크립트는
# 그 값을 바꾼 뒤 원본 값이 되풀이된 파일(check-environment 9 가 일치를 강제하는 곳)을 같은 값으로 고친다.
# 포트 블록: PORT_BASE 한 자리 + 컨테이너 포트(2 → 28000/25173/25432/26379/26006/24317).
# 생성물·로컬 파일은 복사하지 않는다. docker 는 띄우지 않는다.
set -euo pipefail

usage() { echo "usage: $0 [--git] DIR NAME PORT_BASE   (NAME: [a-z0-9][a-z0-9_-]*, PORT_BASE: 1..5)" >&2; exit 2; }

GIT_INIT=0
if [ "${1:-}" = "--git" ]; then GIT_INIT=1; shift; fi
[ $# -eq 3 ] || usage
DIR=$1 NAME=$2 BASE=$3

WS=$(cd "$(dirname "$0")/.." && pwd)
SRC_REL=${LLM_BENCH_SANDBOX:-sandbox}
SRC="$WS/$SRC_REL"
[ -f "$SRC/.env.example" ] || { echo "원본 $SRC/.env.example 이 없다" >&2; exit 1; }

[[ $NAME =~ ^[a-z0-9][a-z0-9_-]*$ ]] || { echo "NAME '$NAME': compose 프로젝트 이름은 [a-z0-9][a-z0-9_-]* 여야 한다" >&2; exit 2; }
[[ $BASE =~ ^[1-5]$ ]] || { echo "PORT_BASE '$BASE': 1..5 한 자리여야 한다(호스트 포트 ≤ 65535)" >&2; exit 2; }
if [ -e "$DIR" ] && [ -n "$(ls -A "$DIR" 2>/dev/null)" ]; then
  echo "DIR '$DIR' 가 이미 있고 비어 있지 않다 — 덮어쓰지 않는다" >&2; exit 1
fi

# 원본의 값 — 리터럴 대신 원본 .env.example 에서 읽는다.
env_value() { sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*\\([^[:space:]]*\\).*/\\1/p" "$SRC/.env.example" | head -1; }
OLD_NAME=$(env_value COMPOSE_PROJECT_NAME)
[ -n "$OLD_NAME" ] || { echo "원본 .env.example 에 COMPOSE_PROJECT_NAME 이 없다" >&2; exit 1; }
[ "$NAME" != "$OLD_NAME" ] || { echo "NAME 이 원본과 같다($OLD_NAME) — 같은 compose 볼륨에 내려앉는다" >&2; exit 2; }

# 포트 키 → 컨테이너 포트(새 값 = PORT_BASE + 이 값). docker-compose.yml 의 컨테이너 쪽과 같다
# (FRONTEND 는 nginx 80 이 아니라 Vite 개발 서버 짝 5173 을 쓴다).
PORT_KEYS="BACKEND_PORT:8000 FRONTEND_PORT:5173 POSTGRES_PORT:5432 REDIS_PORT:6379 PHOENIX_UI_PORT:6006 PHOENIX_GRPC_PORT:4317"
SUBST=""
for kv in $PORT_KEYS; do
  key=${kv%%:*} inner=${kv##*:}
  old=$(env_value "$key")
  [ -n "$old" ] || { echo "원본 .env.example 에 $key 가 없다" >&2; exit 1; }
  new="$BASE$inner"
  [ "$old" != "$new" ] || echo "경고: $key = $new 이 원본과 같다 — 두 스택을 동시에 띄울 수 없다" >&2
  # 숫자 경계로만 바꾼다(다른 숫자의 일부는 건드리지 않는다).
  SUBST+="s/(?<!\\d)$old(?!\\d)/$new/g;"
done

mkdir -p "$DIR"
DST=$(cd "$DIR" && pwd)
case "$DST/" in "$SRC/"*) echo "DIR 가 원본 안이다 — 원본 밖에 둔다" >&2; exit 2 ;; esac

rsync -a \
  --exclude '.env' --exclude '.env.qa' --exclude '.env.ci' \
  --exclude '.venv/' --exclude 'node_modules/' --exclude '__pycache__/' \
  --exclude '.pytest_cache/' --exclude '.ruff_cache/' --exclude '.mypy_cache/' \
  --exclude 'coverage/' --exclude '.coverage' --exclude 'htmlcov/' \
  --exclude 'dist/' --exclude '*.tsbuildinfo' --exclude '.vite/' \
  --exclude '/decks/*/slides.html' --exclude '/.omp/state/' \
  --exclude '.git/' --exclude '.DS_Store' --exclude 'WATCHDOG.yml' \
  "$SRC/" "$DST/"

# 원본 값이 되풀이된 파일만 고친다 — 나머지(규칙·훅·코드)는 루트 env 를 읽는다.
REPEATS=(.env.example backend/.env.example api/.env.example .vscode/launch.json SANDBOX.md)
for rel in "${REPEATS[@]}"; do
  f="$DST/$rel"
  [ -f "$f" ] || continue
  perl -pi -e "${SUBST}s/\\Q$OLD_NAME\\E/$NAME/g;" "$f"
done
# .env.example 의 COMPOSE_PROJECT_NAME 은 위 치환이 바꿨는지 직접 확인한다.
grep -Eq "^COMPOSE_PROJECT_NAME[[:space:]]*=[[:space:]]*$NAME[[:space:]]*$" "$DST/.env.example" \
  || { echo "복사본 .env.example 의 COMPOSE_PROJECT_NAME 치환 실패" >&2; exit 1; }

for rel in . backend api; do
  [ -f "$DST/$rel/.env.example" ] && cp "$DST/$rel/.env.example" "$DST/$rel/.env"
done

if [ -f "$DST/decks/Makefile" ]; then
  make -s -C "$DST/decks" build >/dev/null
fi

if [ "$GIT_INIT" = 1 ]; then
  git -C "$DST" init -q
  echo "git init 완료(커밋은 하지 않았다)"
fi

echo "==> $DST  (compose: $NAME)"
grep -E '^(COMPOSE_PROJECT_NAME|[A-Z_]+_PORT)[[:space:]]*=' "$DST/.env" | sed 's/^/    /'
cat <<EOF
다음: cd $DST && (cd backend && uv sync) && (cd frontend && npm install) && make db-init && make verify
러너로 돌리려면 워크스페이스 안에 두고 git add 한 뒤 LLM_BENCH_SANDBOX=<워크스페이스 기준 경로> 로 가리킨다.
EOF

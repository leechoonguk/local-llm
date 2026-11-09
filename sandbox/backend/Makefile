.PHONY: help install dev down migrate migrate-gen migrate-down verify test test-fast fix lint typecheck clean

UV := uv

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-12s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies (uv sync)
	$(UV) sync

# The host port comes from the root .env (BACKEND_PORT); start.sh reads it.
BACKEND_PORT ?= $(shell sed -n 's/^BACKEND_PORT[[:space:]]*=[[:space:]]*\([0-9]*\).*/\1/p' ../.env 2>/dev/null || true)
BACKEND_PORT := $(if $(BACKEND_PORT),$(BACKEND_PORT),8000)

dev: ## Run backend locally (migrate + uvicorn on BACKEND_PORT, reload)
	ENV=local BACKEND_PORT=$(BACKEND_PORT) ./scripts/start.sh

down: ## Stop backend (kill uvicorn on BACKEND_PORT)
	lsof -ti:$(BACKEND_PORT) | xargs kill -9 2>/dev/null; echo "==> stopped :$(BACKEND_PORT)"

# alembic 을 실행하고, 실패가 DB 이력과 디스크 리비전의 어긋남이면 출구를 덧붙인다(사용: $(call alembic,upgrade head)).
# 실측: 적용한 리비전 파일을 지운 뒤 "Can't locate revision" 이 14회 이어졌고, alembic 출력은 무엇을 할지 말하지 않았다.
define alembic
out=$$(.venv/bin/alembic $(1) 2>&1); s=$$?; printf '%s\n' "$$out"; \
if [ $$s -ne 0 ]; then \
  if printf '%s' "$$out" | grep -q "Can't locate revision"; then \
    echo "NOTE: the database is at a revision whose file is no longer in alembic/versions (deleted or renumbered after it was applied). Rebuild the database from the files on disk with \`make db-init\` (project root), then migrate again. Do not stamp or edit alembic_version."; \
  elif printf '%s' "$$out" | grep -q "Target database is not up to date"; then \
    echo "NOTE: revisions on disk are not applied yet - run \`make -C backend migrate\` first. Generate revisions one at a time; each numbers itself after the last."; \
  fi; \
fi; exit $$s
endef

migrate: ## Apply alembic migrations to head
	@$(call alembic,upgrade head)

migrate-down: ## Roll back the most recent migration (alembic downgrade -1)
	@$(call alembic,downgrade -1)

# autogenerate 는 모델과 DB 를 비교한다 — 적용 안 한 리비전이 있으면 같은 변경을 또 만든다. 그래서 먼저 head 로 올린다.
# 그 전에 적용 안 한 빈 리비전이 있으면 멈춘다 — 올린 뒤에 지우면 DB 가 파일 없는 리비전을 가리킨다(실측 r7, 15분).
# 동시 실행은 같은 번호를 두 번 만든다(한 배치에 여섯 번) — 디렉터리 잠금으로 하나씩, 주인이 죽은 잠금은 걷는다.
# 빈 upgrade() 는 세 경우다(시드·autogenerate 가 못 보는 변경·모델 미작성) — 출력에서 구분해 준다.
GEN_LOCK := alembic/.migrate-gen.lock
EMPTY_UPGRADE = ! sed -n '/^def upgrade/,/^def downgrade/p' $(1) | grep -qE '^\s+op\.'
migrate-gen: ## Generate a new migration from model changes (usage: make migrate-gen m="msg")
	@test -n "$(strip $(m))" || { echo 'ERROR: non-empty m="<message>" is required - the message becomes the filename slug'; exit 1; }
	@if ! mkdir $(GEN_LOCK) 2>/dev/null; then \
		kill -0 "$$(cat $(GEN_LOCK)/pid 2>/dev/null)" 2>/dev/null && { echo "ERROR: another migrate-gen is running - run them one at a time; each numbers itself after the last."; exit 1; }; \
		rm -rf $(GEN_LOCK); mkdir $(GEN_LOCK) || exit 1; \
	fi; echo $$$$ > $(GEN_LOCK)/pid; trap 'rm -rf $(GEN_LOCK)' EXIT; \
	cur=$$(.venv/bin/alembic current 2>/dev/null | awk 'NR==1{print $$1}'); \
	for f in alembic/versions/[0-9]*_*.py; do \
		n=$$(basename $$f | cut -d_ -f1); \
		if [ -n "$$cur" ] && [ "$$n" -gt "$$cur" ] 2>/dev/null && $(call EMPTY_UPGRADE,$$f); then \
			echo "ERROR: $$f is not applied yet and its upgrade() is empty. Fill it (data seed, or op.* calls autogenerate cannot produce) or delete it before generating another revision."; exit 1; \
		fi; \
	done; \
	( $(call alembic,upgrade head) ) >/dev/null || { $(call alembic,upgrade head); }; \
	next=$$(($$(ls alembic/versions/[0-9]*_*.py 2>/dev/null | xargs -L1 basename | cut -d_ -f1 | sort -n | tail -1) + 1)); \
	echo "==> new migration rev: $$next"; \
	.venv/bin/alembic revision --autogenerate --rev-id $$next -m "$(m)" || exit 1; \
	f=$$(ls alembic/versions/$${next}_*.py); \
	if $(call EMPTY_UPGRADE,$$f); then \
		echo "NOTE: $$f has an empty upgrade() - autogenerate found no model change. It is not applied yet; settle it before running migrate or migrate-gen again: (1) data seed - fill upgrade() with op.bulk_insert(sa.table(...), [...]); (2) a change autogenerate cannot compare (a CHECK body, a server default, an enum value) - keep this file and write the op.* calls into upgrade() and downgrade(); (3) the model is not written or registered yet - delete this file now, write the model, generate again."; \
	fi

verify: lint typecheck test ## Run lint, typecheck, and test (fail-fast)

# 스위트 전체의 xdist 설정 — 워커는 성능 코어 수(macOS, 없으면 auto), 분배는 worksteal. 실측(decks/harness-history·재측정 각 2~3회):
# `-n auto`(효율 코어까지 12워커, load 분배) 25.5초 → 18.3초 — 느린 테스트 몇 개가 한 워커에 몰리던 꼬리가 사라진다.
XDIST := -n $(or $(shell sysctl -n hw.perflevel0.physicalcpu 2>/dev/null),auto) --dist worksteal

test: ## Run tests (pytest, xdist 워커 병렬 — 스위트 전체는 병렬이 모두 이득이다)
	.venv/bin/pytest -q $(XDIST)

# 이 작업 트리가 HEAD 대비 고치거나 새로 쓴 app 모듈(지운 파일 제외) — git 밖이면 빈다.
CHANGED_APP = { git diff --name-only --relative --diff-filter=d HEAD -- app; git ls-files -o --exclude-standard -- app; } 2>/dev/null | grep '\.py$$'
# t= 가 통째로 고른 테스트 파일의 줄기(test_<줄기>.py). 노드(::)·-k 로 좁힌 실행은 파일의 일부만 돌아 빠진 줄이 뜻이 없다 — 비운다.
TEST_STEMS = $(if $(or $(findstring ::,$(t)),$(filter -k%,$(t))),,$(patsubst test_%.py,%,$(filter test_%.py,$(notdir $(t)))))

# 문턱 없이 돌리고, 통과하면 이 실행이 닿지 않은 줄을 보여 준다 — m= 모듈(경로·점 표기), m 이 없으면 이 작업 트리가 바꾼 app 모듈
# 가운데 t= 의 테스트 파일과 이름이 같은 것(t 도 없으면 바꾼 모듈 전부, 스위트 전체라 병렬). 볼 모듈이 없으면 커버리지 없이 돈다.
# 측정(decks/harness-history): 커버리지 없는 실행이 셀당 중앙값 18회, 커버리지 표는 1.5회였고, 빠진 줄 몇 개는 마감 게이트에서
# 33~43분에야 처음 보였다 — 그 68건 중 28건은 같은 이름의 테스트 파일이 중앙값 8.8분 앞서 통과하고 있었다.
test-fast: ## Run tests without the coverage gate, then list unreached lines of the changed modules they are named after (usage: make test-fast t="tests/api/test_x.py" [m="app/services/x.py"])
	@mods="$(m)"; stems=" $(TEST_STEMS) "; \
	if [ -z "$$mods" ]; then for f in $$($(CHANGED_APP)); do \
	  if [ -z "$(strip $(t))" ] || [ "$${stems#* $$(basename "$$f" .py) }" != "$$stems" ]; then mods="$$mods $$f"; fi; done; fi; \
	if [ -z "$$mods" ]; then exec .venv/bin/pytest -q --no-cov $(if $(t),,$(XDIST)) $(t); fi; \
	cov=$$(for c in $$mods; do printf -- '--cov=%s ' "$$(printf '%s' "$$c" | sed -e 's|/$$||' -e 's|\.py$$||' -e 's|/|.|g')"; done); \
	.venv/bin/pytest -q -o addopts= $(if $(t),,$(XDIST)) $$cov --cov-report= $(t) || exit $$?; \
	rows=$$(.venv/bin/coverage report 2>/dev/null | grep -E '^app/.* [0-9]+%'); \
	if [ -n "$$rows" ]; then echo "lines this run did not reach - the closing suite must reach each from some test (file, statements, missed, cover, missing lines):"; echo "$$rows"; \
	else echo "coverage: this run reaches every line of$$(printf ' %s' $$mods)"; fi

# lint 자동수정은 lint 와 같은 범위(alembic 포함) — 기존 마이그레이션은 lint 초록이라 바뀌지 않고, 세션이 고친 env.py·새 리비전만
# 고쳐진다. 범위가 lint 보다 좁으면 alembic 의 I001 을 고칠 경로가 없어 한 셀이 fix·lint 를 번갈아 40여 회 돌다 마감 차단 8회로
# 끝났다(decks/harness-history). 포맷은 app/tests 만 — 포맷터는 기존 마이그레이션을 통째로 재서식한다(불변 산출물).
fix: ## Auto-fix lint (app alembic tests) and formatting (app tests — 마이그레이션은 불변 산출물)
	.venv/bin/ruff check --fix app alembic tests
	.venv/bin/ruff format app tests

# 위반당 한 줄(concise) — 전체 형식은 위반마다 15~23줄(I001 은 import 블록 전체)이라 `| head` 예산을 먹어 판정이 잘렸다
# (decks/harness-history, 4판 24회). m= 은 경로를 좁힌다 — 모델이 `make lint m=…` 을 불렀다가 무시된 채 전체를 받았다(3세션).
lint: ## Lint (ruff) (usage: make lint [m="app/services/x.py tests/x.py"])
	.venv/bin/ruff check --output-format=concise $(or $(m),app alembic tests)

typecheck: ## Type-check (pyright)
	.venv/bin/pyright

clean: ## Remove test, lint, coverage, and Python caches
	rm -rf .coverage .coverage.* .pytest_cache .ruff_cache cov_html htmlcov
	find . -type d -name __pycache__ -prune -exec rm -rf {} +

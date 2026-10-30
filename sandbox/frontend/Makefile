.PHONY: help install dev down verify lint typecheck build clean

NPM := npm

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "   \033[36m%-12s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies (npm install)
	$(NPM) install

# The host port comes from the root .env (FRONTEND_PORT) - vite.config.ts reads
# the same key, so `down` cannot target a port `dev` did not use.
FRONTEND_PORT ?= $(shell sed -n 's/^FRONTEND_PORT[[:space:]]*=[[:space:]]*\([0-9]*\).*/\1/p' ../.env 2>/dev/null || true)
FRONTEND_PORT := $(if $(FRONTEND_PORT),$(FRONTEND_PORT),5173)

dev: ## Run Vite dev server (FRONTEND_PORT from the root .env, background)
	nohup npx vite > /tmp/vite.log 2>&1 & disown; echo "==> Frontend PID: $$! (:$(FRONTEND_PORT))"

down: ## Stop frontend (kill Vite on its configured port)
	lsof -ti:$(FRONTEND_PORT) | xargs kill -9 2>/dev/null; echo "==> stopped :$(FRONTEND_PORT)"

verify: lint typecheck build ## Run lint, typecheck, and build (fail-fast)

lint: ## Lint (eslint)
	npx eslint .

# --pretty 는 오류 줄 아래에 밑줄과 "expected type comes from property …" 를 붙인다 — 한 줄 형식은 한 줄의 어느 값이
# 틀렸는지 말하지 않아, 같은 줄의 다른 키를 고치며 같은 오류를 8~13번 되돌린 세션이 셋 있었다. 색 코드는 걷어낸다.
typecheck: ## Type-check (tsc --noEmit)
	@echo "npx tsc --noEmit"; out=$$(npx tsc --noEmit --pretty 2>&1); status=$$?; \
		[ -z "$$out" ] || printf '%s\n' "$$out" | perl -pe 's/\e\[[0-9;]*m//g'; exit $$status

build: ## Production build (tsc -b && vite build)
	npx tsc -b && npx vite build

clean: ## Remove build, Vite, and TypeScript caches
	rm -rf dist .vite node_modules/.vite *.tsbuildinfo

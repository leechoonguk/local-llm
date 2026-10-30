.PHONY: agent-trace check-changed probe-external-api check-omp-types hook-report check-api-flow-verbose help build up down infra-up infra-down db-init db-query logs logs-follow ps clean config docker-clean verify check-backend-domain check-backend-contract check-backend-migrations check-backend-table-design check-backend-model-files check-backend-repository-files check-backend-service-injection check-backend-agent check-backend-agent-contract check-backend-relations check-backend-auth check-backend-exceptions check-backend-api-http check-backend-router-params check-backend-naming check-backend-transaction check-backend-batch check-backend-ledger check-backend-tests check-backend-middleware check-backend-app-setup check-backend-core-config check-backend-rate-limit check-backend-background-tasks check-backend-ownership check-backend-audit-log check-backend-redis-cache check-backend-file-upload check-backend-sse check-backend-api-keys check-backend-integration check-backend-integration-configuration check-environment check-duplicate-blocks check-code-layout check-tooling check-frontend-code check-frontend-domain check-frontend-api-layer check-frontend-screens check-frontend-design check-frontend-components check-frontend-agent-ui check-frontend-routing check-frontend-contract check-frontend-types check-frontend-i18n check-ast-rules check-omp-types check-omp-hooks check-omp-rules check-omp-skills check-makefiles check-decks-sync check-product-areas check-verify endure-arm endure hook-report check-api-flow check-api-flow-verbose probe-external-api %

# `-p` on every invocation, not just `name:` in the file and COMPOSE_PROJECT_NAME
# in the env file: an environment variable outranks both, so a shell that has
# sourced .env - or a container that carries one - silently retargets the
# stack. The flag outranks the variable, so the target names its own project.
# The name itself is read from this checkout's env file (.env, else the
# committed .env.example) - `:=`, not `?=`, so an exported shell variable still
# cannot retarget it. One value per checkout is what lets a cloned checkout
# run next to this one.
COMPOSE_PROJECT_NAME := $(shell for f in .env .env.example; do sed -n 's/^COMPOSE_PROJECT_NAME[[:space:]]*=[[:space:]]*\([a-z0-9][a-z0-9_-]*\).*/\1/p' $$f 2>/dev/null; done | head -1)
ifeq ($(COMPOSE_PROJECT_NAME),)
$(error COMPOSE_PROJECT_NAME is missing from .env and .env.example - the compose project must be named)
endif
DC := docker compose -p $(COMPOSE_PROJECT_NAME)

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-12s\033[0m %s\n", $$1, $$2}'

build: ## Build all service images
	$(DC) build

up: ## Start the full stack (detached)
	$(DC) up -d --build

down: ## Stop and remove all containers
	$(DC) down

infra-up: ## Start only infrastructure (postgres + redis + phoenix)
	$(DC) up -d postgres redis phoenix

infra-down: ## Stop infrastructure only (postgres + redis + phoenix)
	$(DC) down postgres redis phoenix

db-init: ## Reset DB: drop volumes, recreate, run migrations
	$(DC) down -v postgres
	$(DC) up -d --wait postgres
	$(MAKE) -C backend migrate

db-query: ## Run SQL against the app database at head (usage: make db-query q="SELECT ...")
	@$(MAKE) -C backend migrate >/dev/null
	@test -n '$(q)' || { echo 'usage: make db-query q="SELECT ..."' >&2; exit 2; }
	@Q="$(q)"; $(DC) exec -T postgres psql -U $${POSTGRES_USER:-app} -d $${POSTGRES_DB:-app} -P pager=off -c "$$Q"

# 끝나는 명령이어야 출력을 모아 보는 호출(파이프·$( ))이 돌아온다 — 따라가기는 logs-follow 로 따로 둔다.
logs: ## Show the last 200 log lines of all services
	$(DC) logs --tail=200

logs-follow: ## Follow logs from all services (does not return)
	$(DC) logs -f

ps: ## List running services
	$(DC) ps

config: ## Resolve and validate the compose configuration (no containers touched)
	$(DC) config --quiet

clean: ## Remove backend and frontend caches
	$(MAKE) -C backend clean
	$(MAKE) -C frontend clean

docker-clean: ## Stop services and remove Docker volumes (data loss!)
	$(DC) down -v

check-backend-domain: ## Check backend domain CRUD structure
	node .omp/hooks/post/check-backend-domain.ts

check-backend-contract: ## Check backend surface is reachable from an entry point
	node .omp/hooks/post/check-backend-contract.ts

check-backend-migrations: ## Check ORM ↔ DB sync (alembic check)
	node .omp/hooks/post/check-backend-migrations.ts

check-backend-table-design: ## Check backend table design invariants (1NF, keys, constraints)
	node .omp/hooks/post/check-backend-table-design.ts

check-backend-model-files: ## Check model files (one table, one class, one file)
	node .omp/hooks/post/check-backend-model-files.ts

check-backend-repository-files: ## Check repository files (one repository, one table, named after it)
	node .omp/hooks/post/check-backend-repository-files.ts

check-backend-service-injection: ## Check no service injects another service
	node .omp/hooks/post/check-backend-service-injection.ts

check-backend-agent: ## Check agent boundaries (confined LLM/Phoenix SDKs, import direction, tool names, store keys)
	node .omp/hooks/post/check-backend-agent.ts

check-backend-agent-contract: ## Check the agent contract (registered and worded refusals, typed tool schemas, typed screens, the contract test)
	node .omp/hooks/post/check-backend-agent-contract.ts

check-backend-relations: ## Check ledger edges are viewonly relationships with their own primaryjoin, no ForeignKey, no join by class
	node .omp/hooks/post/check-backend-relations.ts

check-backend-auth: ## Check backend auth conventions
	node .omp/hooks/post/check-backend-auth.ts

check-backend-exceptions: ## Check core exception policy (raise only core exceptions)
	node .omp/hooks/post/check-backend-exceptions.ts

check-backend-api-http: ## Check router ↔ .http sync
	node .omp/hooks/post/check-backend-api-http.ts

check-backend-router-params: ## Check backend router parameter standard (path/body/dep/query)
	node .omp/hooks/post/check-backend-router-params.ts

check-backend-naming: ## Check backend naming conventions
	node .omp/hooks/post/check-backend-naming.ts

check-backend-transaction: ## Check backend transaction conventions
	node .omp/hooks/post/check-backend-transaction.ts

check-backend-batch: ## Check backend batch job conventions
	node .omp/hooks/post/check-backend-batch.ts

check-backend-ledger: ## Check backend ledger feeds and derived tables
	node .omp/hooks/post/check-backend-ledger.ts

check-backend-tests: ## Check backend test standard (per-domain, 8 cases, auth, conftest)
	node .omp/hooks/post/check-backend-tests.ts

check-backend-middleware: ## Check backend middleware (CORS, security headers, request ID, logging)
	node .omp/hooks/post/check-backend-middleware.ts

check-backend-app-setup: ## Check backend app setup (health, OpenAPI metadata, /api/v1)
	node .omp/hooks/post/check-backend-app-setup.ts

check-backend-core-config: ## Check backend core config (settings validators, DB pool, error schema)
	node .omp/hooks/post/check-backend-core-config.ts

check-backend-rate-limit: ## Check backend rate limiting (slowapi on login/signup)
	node .omp/hooks/post/check-backend-rate-limit.ts

check-backend-background-tasks: ## Check backend background tasks (BackgroundTasks pattern)
	node .omp/hooks/post/check-backend-background-tasks.ts

check-backend-ownership: ## Check backend ownership checks (created_by verification)
	node .omp/hooks/post/check-backend-ownership.ts

check-backend-audit-log: ## Check backend audit log endpoint
	node .omp/hooks/post/check-backend-audit-log.ts

check-backend-redis-cache: ## Check backend Redis cache (TTL + invalidation)
	node .omp/hooks/post/check-backend-redis-cache.ts

check-backend-file-upload: ## Check backend file upload (size + content-type guards)
	node .omp/hooks/post/check-backend-file-upload.ts

check-backend-sse: ## Check backend SSE (EventSourceResponse)
	node .omp/hooks/post/check-backend-sse.ts

check-backend-api-keys: ## Check backend API keys (X-API-Key dependency)
	node .omp/hooks/post/check-backend-api-keys.ts

check-backend-integration: ## Check backend external API integration contract
	node .omp/hooks/post/check-backend-integration.ts


check-backend-integration-configuration: ## Check database-managed integration configuration contract
	node .omp/hooks/post/check-backend-integration-configuration.ts


check-environment: ## Check .env + settings.py + root↔backend sync
	node .omp/hooks/post/check-environment.ts

check-duplicate-blocks: ## Check for duplicated block runs (stale rewrite + partial edits)
	node .omp/hooks/post/check-duplicate-blocks.ts

check-code-layout: ## Check code layout (comments, banners, constants, member order)
	node .omp/hooks/post/check-code-layout.ts

check-tooling: ## Check tooling language policy (TypeScript hooks, no Python scripts)
	node .omp/hooks/post/check-tooling.ts

check-frontend-code: ## Check frontend code conventions
	node .omp/hooks/post/check-frontend-code.ts

check-frontend-domain: ## Check the frontend 6-layer domain pattern
	node .omp/hooks/post/check-frontend-domain.ts

check-frontend-api-layer: ## Check the frontend API layer (one client, keys, invalidation)
	node .omp/hooks/post/check-frontend-api-layer.ts

check-frontend-screens: ## Check the per-screen-type templates
	node .omp/hooks/post/check-frontend-screens.ts

check-frontend-routing: ## Check paths ↔ routes ↔ navigation and the layout guards
	node .omp/hooks/post/check-frontend-routing.ts

check-product-areas: ## Check each nav area's screen pattern (record / operations / derived)
	node .omp/hooks/post/check-product-areas.ts

check-frontend-contract: ## Check frontend types/endpoints against the backend schemas/routers
	node .omp/hooks/post/check-frontend-contract.ts

check-frontend-types: ## Check request/response types, nullability, optionality, verbs and query params
	node .omp/hooks/post/check-frontend-types.ts

check-frontend-i18n: ## Check locale parity, referenced keys and hardcoded text
	node .omp/hooks/post/check-frontend-i18n.ts

check-frontend-design: ## Check the design system (theme tokens, metrics, component vocabulary)
	node .omp/hooks/post/check-frontend-design.ts

check-frontend-components: ## Check component boundaries (no shape written twice)
	node .omp/hooks/post/check-frontend-components.ts

check-frontend-agent-ui: ## Check every PRIMITIVE row is a registered agent-ui component with its props and slots
	node .omp/hooks/post/check-frontend-agent-ui.ts

check-ast-rules: ## Prove every ast-grep rule fires (valid/invalid cases)
	node .omp/hooks/post/check-ast-rules.ts

check-omp-types: ## Type-check the harness TypeScript (.omp/**/*.ts)
	node .omp/hooks/post/check-omp-types.ts

check-omp-hooks: ## Check OMP hooks directory structure
	node .omp/hooks/post/check-omp-hooks.ts

check-omp-rules: ## Verify .omp/rules/ files are in sync with AGENTS.md
	node .omp/hooks/post/check-omp-rules.ts
check-omp-skills: ## Check skills catalog against discovered SKILL.md files
	node .omp/hooks/post/check-omp-skills.ts


check-makefiles: ## Check Makefile targets consistency
	node .omp/hooks/post/check-makefiles.ts

check-decks-sync: ## Check decks/harness-rules/slides.md mentions all rules/hooks/AST dirs
	node .omp/hooks/post/check-decks-sync.ts

check-verify: ## Run backend + frontend verify (lint, typecheck, test/build)
	node .omp/hooks/post/check-verify.ts

hook-report: ## Report what the post hooks actually cost and which never warned
	node .omp/hooks/lib/hook-metrics.ts

agent-trace: ## Print one chat conversation's Phoenix traces as the agent's flow (usage: make agent-trace c=<conversation id or chat URL>)
	@test -n '$(c)' || { echo 'usage: make agent-trace c=<conversation id, or the chat URL with ?c=>' >&2; exit 2; }
	node .omp/hooks/lib/backend-agent-trace.ts '$(c)'

check-changed: ## Run the check-* targets whose hook scope covers the changed files (the unit gate for harness checks)
	node .omp/hooks/lib/hook-changed-checks.ts

check-api-flow: ## Run every api/*.http against the running stack (proves state neutrality)
	node .omp/hooks/lib/backend-api-flow.ts

check-api-flow-verbose: ## Same, printing every block's declared vs actual status
	node .omp/hooks/lib/backend-api-flow.ts --verbose

probe-external-api: ## Measure a provider before integrating it (usage: make probe-external-api url='https://host/api/KEY/SVC/json/{start}/{end}' filter='K=V' since='K=YYYYMMDD')
	@test -n '$(url)' || { echo "usage: make probe-external-api url='https://host/api/KEY/SVC/json/{start}/{end}' [filter='K=V'] [since='K=YYYYMMDD'] [root=/WRAPPER]" >&2; exit 2; }
	@node .omp/hooks/lib/backend-external-api-probe.ts --url '$(url)' \
		$(if $(filter),--filter '$(filter)') $(if $(since),--since '$(since)') $(if $(root),--root '$(root)')

verify: check-backend-domain check-backend-contract check-backend-migrations check-backend-table-design check-backend-model-files check-backend-repository-files check-backend-service-injection check-backend-agent check-backend-agent-contract check-backend-relations check-backend-auth check-backend-exceptions check-backend-api-http check-backend-router-params check-backend-naming check-backend-transaction check-backend-batch check-backend-ledger check-backend-tests check-backend-middleware check-backend-app-setup check-backend-core-config check-backend-rate-limit check-backend-background-tasks check-backend-ownership check-backend-audit-log check-backend-redis-cache check-backend-file-upload check-backend-sse check-backend-api-keys check-backend-integration check-backend-integration-configuration check-environment check-duplicate-blocks check-code-layout check-tooling check-frontend-code check-frontend-domain check-frontend-api-layer check-frontend-screens check-frontend-design check-frontend-components check-frontend-agent-ui check-frontend-routing check-frontend-contract check-frontend-types check-frontend-i18n check-product-areas check-ast-rules check-omp-types check-omp-hooks check-omp-rules check-omp-skills check-makefiles check-decks-sync check-verify ## Run all OMP hooks + backend + frontend verify

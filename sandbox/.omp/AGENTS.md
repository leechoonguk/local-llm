# FastAPI Standard — Project Guide

## Overview

FastAPI + SQLAlchemy 2.0 (async) + Alembic + Pydantic 2 + APScheduler.
Backend in `backend/`, frontend in `frontend/` (Vite + React + TypeScript).
Python ≥ 3.13, uv for dependency management.

## Project Structure

```
backend/
  app/
    models/         SQLAlchemy ORM models (Base, AuditMixin, domain models)
    schemas/        Pydantic schemas (Create, Read, Update, Internal variants)
    repositories/   Async CRUD repositories (session-scoped)
    services/       Thin service layer (business logic adapter)
    routers/        FastAPI APIRouter endpoints (RESTful CRUD)
    dependencies/   DI wiring (core, services)
    core/           Settings, database engine
    batch/          Scheduled background jobs (APScheduler)
    tests/          pytest + httpx TestClient
  alembic/          DB migrations
  scripts/          start.sh
  Makefile
  pyproject.toml
frontend/
  src/              React + TypeScript
  vite.config.ts
decks/
  Makefile          Build all decks to HTML (Marp)
  <deck>/           One directory per deck (slides.md source)
.omp/              rules/ hooks/ maintainer/
```

## Rules

Each area's rules are in `.omp/rules/`, listed in the system prompt; read one by section with `rule://<name>`.
`.omp/RULES.md` is the always-apply guide. `.omp/maintainer/` documents the harness itself and is not part of the rulebook.

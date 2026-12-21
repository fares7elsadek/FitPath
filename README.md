# FitPath — Smart Hiring Assistant (Backend)

AI-powered personal hiring assistant backend built with FastAPI, async SQLAlchemy 2, PostgreSQL + `pgvector`, and Clean Architecture modules.

## Quick Start (Docker Compose)

```bash
# 1. Configure environment
cp .env.example .env

# 2. Build and start PostgreSQL + pgvector and the FastAPI app
#    (automatically runs Alembic migrations and seeds the predefined user)
docker compose -f docker/docker-compose.yaml up --build
```

The API will be available at `http://localhost:8000` (Swagger UI at `http://localhost:8000/docs`).

## Local Development (without Docker for API)

```bash
# 1. Start PostgreSQL + pgvector
docker compose -f docker/docker-compose.yaml up -d postgres

# 2. Configure environment
cp .env.example .env

# 3. Run database migrations
uv run alembic upgrade heads

# 4. Seed the single predefined user account
uv run fitpath seed-user

# 5. Start the API server
uv run uvicorn app.main:create_app --factory --reload --host 0.0.0.0 --port 8000
```

## Verification & Testing

```bash
# Lint, format & static types
uv run ruff check src tests
uv run ruff format --check src tests
uv run mypy src

# Unit tests (no DB required)
uv run pytest -m "not integration" --cov=src/app --cov-report=term-missing

# Integration & API tests (requires postgres-test container)
docker compose -f docker/docker-compose.yaml --profile test up -d postgres-test
uv run pytest -m integration
```

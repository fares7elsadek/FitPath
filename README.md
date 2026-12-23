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

# 6. Start the background worker & periodic scheduler
uv run fitpath worker
```

## Supported ATS Job Source Integrations

FitPath ingests public job postings from eight ATS providers through the same normalization, layered deduplication (`L1`–`L5`), canonical job linking, and lifecycle-tracking pipeline:

| Provider (`provider_kind`) | Required Config Fields | Optional Config Fields | Public Endpoint Format |
| :--- | :--- | :--- | :--- |
| **Greenhouse** (`greenhouse`) | `board_token` | — | `GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true` |
| **Lever** (`lever`) | `site` | `region` (`"us"` \| `"eu"`, default `"us"`) | `GET https://api[.eu].lever.co/v0/postings/{site}?mode=json&limit=100&skip={offset}` |
| **Ashby** (`ashby`) | `board_name` | — | `GET https://api.ashbyhq.com/posting-api/job-board/{board_name}?includeCompensation=true` |
| **Workable** (`workable`) | `account_slug` | — | `GET https://apply.workable.com/api/v1/widget/accounts/{account_slug}?details=true` |
| **Recruitee** (`recruitee`) | `subdomain` | `department`, `tag` | `GET https://{subdomain}.recruitee.com/api/offers/` |
| **Teamtailor** (`teamtailor`) | `company_slug` **or** `feed_url` | — | `GET https://{company_slug}.teamtailor.com/jobs.rss?per_page=100&offset={offset}` (or custom `feed_url`) |
| **SmartRecruiters** (`smartrecruiters`) | `company_identifier` | `fetch_details` (`bool`, default `true`) | `GET https://api.smartrecruiters.com/v1/companies/{company_identifier}/postings?limit=100&offset={offset}` + `GET .../postings/{id}` |
| **Personio** (`personio`) | `company_slug` | `domain` (`"de"` \| `"com"`, default `"de"`), `language` (e.g. `"en"`, `"de"`) | `GET https://{company_slug}.jobs.personio.{domain}/xml` (with optional `?language={language}`) |

### Provider-Specific Notes & Limitations

- **No global company directory**: Public ATS endpoints are scoped per company/account slug. Each target company must be registered as a `job_sources` entry (or auto-detected from its career page URL).
- **Workable**: Uses the public widget JSON API with `?details=true` to retrieve full descriptions in a single request. Hidden locations are skipped; salary is only populated if explicitly included by the employer.
- **Recruitee**: Public `/api/offers/` returns all open offers for a company subdomain. Draft/closed offers and `talent_pool` entries are excluded automatically.
- **Teamtailor**: Uses public RSS 2.0 XML feeds (`/jobs.rss`) rather than the authenticated Teamtailor API. Custom career-site domains are supported via `feed_url` (protected by outbound SSRF validation). RSS feeds typically omit salary and employment type; missing optional fields remain `null` and incomplete `<item>` nodes without `<title>` or `<link>` are skipped cleanly.
- **SmartRecruiters**: List responses omit full job ad descriptions, so FitPath paginates `/postings` (`limit=100`) and fetches individual `/postings/{id}` details when `fetch_details=true`. Per-host rate limiting and `Retry-After` backoff are enforced automatically; postings that disappear (`404`) between list and detail calls are skipped safely.
- **Personio**: Employers must explicitly enable the public XML career feed in Personio (*Settings → Recruiting → Career page → Activations → XML feed*). If disabled, Personio responds with `404`/`403` or an HTML page; FitPath records a clear structured scan error and preserves existing job records without corrupting them. Application URLs are constructed from the canonical company career site (`https://{company_slug}.jobs.personio.{domain}/job/{id}#apply`).

### Registering a Company Source

All eight providers support both **URL auto-detection** and **explicit registration** via the authenticated `/api/v1/sources` API:

```bash
# 1. Auto-detect provider and slug from a careers or board URL
curl -X POST http://localhost:8000/api/v1/sources/detect \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://apply.workable.com/acme-cloud"}'

# 2. Create source directly from careers_url (auto-detects ATS and auto-creates company if omitted)
curl -X POST http://localhost:8000/api/v1/sources \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"careers_url": "https://alpentech.jobs.personio.de/xml?language=en"}'
```

Explicit registration examples per new ATS:

```json
// Workable
{"provider_kind": "workable", "config": {"account_slug": "acme-cloud"}}

// Recruitee
{"provider_kind": "recruitee", "config": {"subdomain": "nordictech"}}

// Teamtailor (hosted subdomain or custom career-site RSS feed)
{"provider_kind": "teamtailor", "config": {"company_slug": "fjord"}}
{"provider_kind": "teamtailor", "config": {"feed_url": "https://careers.example.com/jobs.rss"}}

// SmartRecruiters
{"provider_kind": "smartrecruiters", "config": {"company_identifier": "GlobalRetail", "fetch_details": true}}

// Personio
{"provider_kind": "personio", "config": {"company_slug": "alpentech", "domain": "de", "language": "en"}}
```

Optional top-level fields on `POST /api/v1/sources` include `company_id`, `display_name`, `careers_url`, `enabled` (`true`/`false`), and `scan_interval_minutes` (`15`–`10080`).

### Bulk Import & Global Periodic Schedule

```bash
# Bulk-detect and register multiple career page URLs with a shared periodic scan interval
curl -X POST http://localhost:8000/api/v1/sources/bulk \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "urls": [
      "https://boards.greenhouse.io/stripe",
      "https://apply.workable.com/acme-cloud",
      "https://company.com/careers"
    ],
    "scan_interval_minutes": 180,
    "enabled": true,
    "enqueue_initial_scan": true
  }'

# Update the periodic scan interval for all job sources at once
curl -X PATCH http://localhost:8000/api/v1/sources/schedule \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"scan_interval_minutes": 60, "only_enabled": false}'
```

### Running Ingestion

```bash
# Option 1: Enqueue an asynchronous scan via the API (processed by the worker)
curl -X POST http://localhost:8000/api/v1/sources/<SOURCE_UUID>/scan \
  -H "Authorization: Bearer $ACCESS_TOKEN"

# Option 2: Run a synchronous scan for a specific source via CLI
uv run fitpath scan-source <SOURCE_UUID>
uv run fitpath scan-source <SOURCE_UUID> --force   # scan even if disabled

# Option 3: Run the periodic scheduler & background worker
uv run fitpath worker
```

## Verification & Testing

```bash
# Lint, format & static types
uv run ruff check src tests
uv run ruff format --check src tests
uv run mypy src

# ATS provider unit & mocked pipeline tests (no DB or live network required)
uv run pytest tests/providers/ tests/unit/test_ats_detect.py tests/api/test_sources_endpoints.py

# All unit & API tests (no DB required)
uv run pytest -m "not integration" --cov=src/app --cov-report=term-missing

# Integration & DB tests (requires postgres-test container)
docker compose -f docker/docker-compose.yaml --profile test up -d postgres-test
uv run pytest -m integration
```

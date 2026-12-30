# FitPath

[![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.165+-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL_16-pgvector-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

**End-to-end personal job discovery, multi-ATS ingestion, deterministic filtering, multi-model AI agent screening (Fitpathy), tailored CV/cover-letter PDF generation, and application tracking platform.**

FitPath automates the operational overhead of a targeted job search: it periodically ingests postings directly from company ATS boards, deduplicates cross-posted roles into canonical jobs, screens out noise with an explainable deterministic rule engine followed by **Fitpathy** — a multi-model AI evaluation engine with priority-based routing, per-model rate/quota limits, and automatic failover — compiles tailored CVs and cover letters on demand via RenderCV and Typst, and tracks applications through interviews and follow-ups.

---

## Table of Contents

- [Screenshots](#screenshots)
- [System Architecture](#system-architecture)
- [Fitpathy AI — Multi-Model Agent Evaluation](#fitpathy-ai--multi-model-agent-evaluation)
- [Engineering Highlights](#engineering-highlights)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [API & CLI Overview](#api--cli-overview)
- [Quick Start](#quick-start)
- [Testing & CI/CD](#testing--cicd)
- [License](#license)

---

## Screenshots

### Discovered Jobs Feed & Live Fitpathy AI Screening
Deduplicated multi-ATS job feed with Stage-1 deterministic filtering tabs, live Fitpathy AI batch progress & daily quota telemetry, and one-click Apply / Reject actions.

<p align="center">
  <img src="docs/screenshots/discovered-jobs-feed.png" alt="FitPath Discovered Jobs feed showing live Fitpathy AI evaluation progress and filtered job cards" width="100%" />
</p>

### Job Detail & Explainable Fitpathy AI Breakdown
Structured compatibility scoring against your profile and CV, explicit gate-failure reasoning, parsed skill/experience signals, persistent manual overrides, and linked deduplicated postings.

<p align="center">
  <img src="docs/screenshots/job-detail-fitpathy-ai.jpg" alt="FitPath Job Detail view showing Fitpathy AI evaluation score, missing skills, parsed requirements, and manual override controls" width="100%" />
</p>

---

## System Architecture

FitPath is built as a **modular monolith** following Clean Architecture (`domain` → `application` → `infrastructure` → `api`), backed by a **single PostgreSQL datastore** serving relational application data, `pgvector`, and the asynchronous background job queue ([Procrastinate](https://procrastinate.readthedocs.io/)) — avoiding the operational overhead of running a separate Redis/RabbitMQ broker.

```mermaid
flowchart LR
    subgraph Client["Frontend (Cloudflare Pages / Nginx)"]
        UI["React 19 + TypeScript SPA\n(TanStack Query · OpenAPI Fetch)"]
    end

    subgraph Backend["Backend Services (Oracle Cloud VM · Docker)"]
        API["FastAPI API\n(Clean Architecture Modules)"]
        PDF["RenderCV + Typst\nEphemeral PDF Compiler"]
        Worker["Procrastinate Worker\n& Periodic Scheduler"]
    end

    subgraph Data["Data Layer"]
        PG[("PostgreSQL 16 + pgvector\nApp Data · Task Queue · Migrations")]
    end

    subgraph External["External Integrations"]
        ATS["145 Job Providers\n(8 Native + 137 ats-scrapers)"]
        LLM["Fitpathy Multi-AI Router\n(Priority · Quotas · Failover)"]
    end

    UI -- "HTTPS / REST + HttpOnly Refresh Cookie" --> API
    API -- "Async SQLAlchemy 2 (asyncpg)" --> PG
    API -- "Semaphore-bounded subprocess" --> PDF
    API -- "Enqueue tasks" --> PG
    Worker -- "Poll / Execute (psycopg 3)" --> PG
    Worker -- "Rate-limited · SSRF-checked HTTP" --> ATS
    Worker -- "Token-packed JSON Schema batches" --> LLM
```

---

## Fitpathy AI — Multi-Model Agent Evaluation

FitPath includes **Fitpathy**, a configurable AI screening agent layer that evaluates open jobs against both your `FilterProfile` and base **CV YAML**, producing structured match scores, strengths, concerns, and approval verdicts (`approved_by_fitpathy` vs `rejected`).

### Multi-AI Priority Routing & Automatic Failover
Instead of hardcoding a single model or API key, FitPath lets you register **multiple AI models/agents**, each with its own priority, encrypted API key, batching budget, and rate limits, behind an extensible `LLMInterface` / `MultiProviderLLM` router (Gemini structured JSON output implemented; provider slots modeled for OpenAI, Anthropic, DeepSeek, and Mistral):

```mermaid
flowchart LR
    Pending["Pending Eligible Jobs\n(Stage-1 relevant / needs_review)"] --> Select["Select Highest-Priority\nEnabled Model with 24h Quota"]
    Select --> Pack["Token-Aware Batch Packing\n(max_input_tokens · batch_size)"]
    Pack --> Eval["Structured JSON Eval\n(Paced by min_seconds_between_requests)"]
    Eval -- "200 OK" --> Commit["Enforce Gates + Preserve Human Overrides\nLog Tokens & Commit Verdicts"]
    Eval -- "429 Rate Limit / Quota Full / Fatal Error" --> Failover["Log Event · Exclude Model for Run\nRoll Over to Next Priority Model"]
    Failover --> Select
```

- **Priority & Quota-Aware Selection**: Before every batch, FitPath queries enabled models ordered by `priority`, checks each model's rolling **24-hour request usage** against `max_requests_per_day`, and automatically picks the highest-priority model with remaining capacity.
- **Seamless Failover Across Models**: If the active model hits a provider rate limit (`429` / `RESOURCE_EXHAUSTED`), exhausts its daily quota, or returns a fatal API error (`400`/`401`/`403`/`404`), FitPath logs the failure, excludes that model for the remainder of the run, and **rolls over to the next highest-priority model** — letting you chain multiple keys or model tiers without dropping jobs.
- **Per-Model Controls & Guardrails**:

| Control Group | Per-Model Settings | Purpose |
| :--- | :--- | :--- |
| **Routing & Identity** | `agent_name`, `provider`, `model_id`, `priority`, `enabled` | Define agent persona, model, and execution order |
| **Quota & Pacing** | `max_requests_per_day`, `max_batches_per_run`, `min_seconds_between_requests` | Enforce rolling 24h limits, per-run caps, and inter-batch cooldowns |
| **Token & Batch Packing** | `jobs_batch_size`, `input_tokens_per_job`, `output_tokens_per_job`, `max_input_tokens`, `max_output_tokens` | Dynamically pack job cards into batches without overflowing context windows |
| **Scoring** | `approval_min_match_pct`, `temperature` | Control strictness threshold and determinism |

### Reliability, Cost & Security Safeguards
- **Token-saving Stage-1 gate**: Hard-rejected deterministic jobs never reach the LLM — only `relevant` and `needs_review` jobs are queued for Fitpathy.
- **Schema-ordered reasoning & server-side gate enforcement**: Structured verdicts require evaluating `title_assessment` → `job_function` → `failed_gates` → `gate_evidence` *before* scoring. If any rejection gate is triggered, Python deterministically caps the score (`≤ 49%`) and rejects the role even if the model attempts to approve it.
- **Prompt-injection defense & human precedence**: Job descriptions are explicitly isolated as untrusted data, and manual user overrides are re-checked immediately before committing so human decisions always win.
- **Encrypted credentials & live telemetry**: Per-model API keys are stored encrypted in PostgreSQL via **Fernet** (AES-128-CBC + HMAC-SHA256) and only exposed as masked previews. Every batch logs status (`succeeded`, `rate_limited`, `failed`), token usage, and errors to power real-time quota and run monitoring (`/api/v1/filters/ai-status`).

---

## Engineering Highlights

### 1. Multi-ATS Ingestion & Resilient Scanning (`sources`)
- **145 supported providers** (143 active out of the box; 2 browser-backed providers gated on optional `cloakbrowser`):
  - **8 native FitPath providers**: `Greenhouse`, `Lever`, `Ashby`, `Workable`, `Recruitee`, `Teamtailor`, `SmartRecruiters`, `Personio`.
  - **94 ATS platforms & marketplaces** via `ats-scrapers`: 46 Tier-1 global/enterprise platforms (Workday, BambooHR, Rippling, iCIMS, SuccessFactors, Eightfold AI, Taleo, Oracle HCM Cloud, Avature, Comeet, Homerun, Factorial, BrassRing, Gusto, Paycor, Phenom, TalentBrew, Paradox, etc.), 42 Tier-2 regional/long-tail ATS platforms, and 6 multi-employer ATS bulk feeds.
  - **14 direct company career sites**: Apple, Uber, Amazon, Google, Shopify, TikTok, ByteDance, Bending Spoons, JD.com, Magnit, Ping An, generic sitemap + JSON-LD `career_site`, plus optional `cloakbrowser`-backed Meta and Tesla.
  - **29 public & commercial job boards**: 9 government boards (USAJOBS, EURES, Bundesagentur für Arbeit, Job Bank Canada, MyCareersFuture, Arbetsförmedlingen, etc.) and 20 commercial/niche boards (Remote OK, We Work Remotely, Y Combinator, Wellfound, Welcome to the Jungle, Built In, SEEK, etc.).
- **URL auto-detection & bulk import**: Detects ATS boards, direct company career sites (e.g., `jobs.apple.com`, `uber.com/.../careers`, `amazon.jobs`), and job boards directly from URLs or embedded career page HTML, creates missing company records, resolves logos, and supports bulk scheduling.
- **Fault-tolerant scanning**:
  - Per-host token-bucket rate limiting (`aiolimiter`), `Retry-After` handling, and exponential failure backoff with automatic source suspension after repeated failures.
  - **Anomaly drop guard**: Aborts ingestion instead of mass-closing jobs if a scan returns an unexpectedly small fraction of the previous posting count (e.g., transient ATS API truncation).
  - **Outbound SSRF protection**: Validates scheme, rejects embedded credentials and internal/metadata hostnames, and resolves DNS to ensure every target IP is globally routable before sending requests.

<details>
<summary>View supported native ATS providers & ats-scrapers catalog breakdown</summary>

| Provider | Config Keys | Public Endpoint Format |
| :--- | :--- | :--- |
| **Greenhouse** | `board_token` | `GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true` |
| **Lever** | `site`, `region?` (`us` \| `eu`) | `GET https://api[.eu].lever.co/v0/postings/{site}?mode=json&limit=100&skip={offset}` |
| **Ashby** | `board_name` | `GET https://api.ashbyhq.com/posting-api/job-board/{board_name}?includeCompensation=true` |
| **Workable** | `account_slug` | `GET https://apply.workable.com/api/v1/widget/accounts/{account_slug}?details=true` |
| **Recruitee** | `subdomain`, `department?`, `tag?` | `GET https://{subdomain}.recruitee.com/api/offers/` |
| **Teamtailor** | `company_slug` or `feed_url` | `GET https://{company_slug}.teamtailor.com/jobs.rss?per_page=100&offset={offset}` |
| **SmartRecruiters** | `company_identifier`, `fetch_details?` | `GET https://api.smartrecruiters.com/v1/companies/{company_identifier}/postings` (+ detail fetch) |
| **Personio** | `company_slug`, `domain?`, `language?` | `GET https://{company_slug}.jobs.personio.{domain}/xml` |

All **137 additional `ats-scrapers` providers** (46 Tier-1 ATSes, 42 Tier-2 ATSes, and 49 Tier-3 company career sites, multi-employer feeds, government boards, and job boards) are declared in `src/app/modules/sources/infrastructure/providers/ats_scrapers/catalog.py` and enabled by default (`ATS_SCRAPERS_MAX_TIER=3`). Browser-only scrapers (`meta`, `tesla`) remain safely gated unless `cloakbrowser` is installed (`ATS_SCRAPERS_ALLOW_BROWSER=true`).

</details>

### 2. Layered L1–L5 Deduplication & Job Lifecycle (`jobs`)
Postings from multiple sources are normalized (title, seniority, work mode, ISO country/city keys, canonical URL, content hash) and merged into canonical jobs under a per-company lock:

| Layer | Strategy | Scope |
| :--- | :--- | :--- |
| **L1** | Database unique constraint on `(source_id, external_id)` | Same source updates |
| **L2** | Exact normalized application URL match | Cross-source / repost |
| **L3** | Exact requisition ID match | Cross-source / repost |
| **L4** | Exact normalized title + overlapping location keys | Cross-source / repost |
| **L5** | Fuzzy title (`RapidFuzz` ≥ 92%) + description similarity (≥ 0.85) + overlapping locations | Open canonical jobs |

- **4 safety guards** prevent false merges across conflicting requisition IDs, different seniority levels, different employment types, or distinct regional postings from the same source. Users can also manually unmerge postings.
- **Lifecycle integrity**: Jobs close only after consecutive missed complete scans (`JOB_CLOSURE_MISSED_SCANS=2`), and **purged-posting tombstones** prevent deleted rejected jobs from re-entering the pipeline on subsequent scans.

### 3. Deterministic Rule Engine & Profile Preview (`filtering`)
- **Explainable Stage-1 screening**: Extracts structured facts from job HTML/text (sections, years of experience, skills, spoken languages, visa/relocation signals) against YAML taxonomies and runs 7 independent rules (`RoleRelevance`, `Seniority`, `EmploymentType`, `LocationAndWorkMode`, `Experience`, `TechStack`, `SpokenLanguage`).
- **Live dry-run preview & versioned sweeps**: Includes a preview endpoint (`POST /api/v1/filters/preview`) to simulate filter profile changes against existing jobs before saving, plus automatic background re-evaluation sweeps whenever rules or profile versions change.
- Feeds only eligible (`relevant` / `needs_review`) jobs forward to **Fitpathy AI** (see [Fitpathy AI](#fitpathy-ai--multi-model-agent-evaluation)).

### 4. Ephemeral CV & Cover Letter PDF Pipeline (`applications`)
- Full application pipeline (Kanban board & filterable table), external job URL metadata extraction, interview round scheduling, recruiter/salary tracking, and event audit logs.
- Renders customizable job-tailoring prompts from the candidate's base CV YAML and job description.
- Compiles **RenderCV** YAML into CVs and **Typst** templates into cover letters inside ephemeral `TemporaryDirectory` sandboxes deleted immediately after streaming bytes to memory.
- Serialized via `asyncio.Semaphore` to cap peak memory on small cloud VMs, with RenderCV's Typst package cache (`@preview/fontawesome`) pre-warmed at Docker image build time.

### 5. Security & Authentication (`auth`)
- **Argon2id** password hashing (`pwdlib`) with dummy hash verification on unknown/inactive users to mitigate timing-based user enumeration.
- Short-lived JWT access tokens (`HS256`) paired with **HttpOnly rotating refresh cookies** (`SameSite`, `Secure` in prod).
- **Refresh token family reuse detection**: Presenting an already-rotated refresh token immediately revokes the entire token family.
- Configurable brute-force account lockout (`LOGIN_MAX_FAILURES`, `LOGIN_LOCKOUT_MINUTES`) with `Retry-After` responses.
- **Single-flight frontend refresh**: Concurrent `401` responses in the SPA share a single refresh request before replaying cloned requests, preventing false token-reuse revocation.

### 6. Type-Safe Full-Stack Contract & UX (`frontend`)
- End-to-end TypeScript safety generated directly from FastAPI's OpenAPI schema (`openapi-typescript` + `openapi-fetch`), eliminating manual API type drift.
- Responsive desktop/mobile shell with `Cmd/Ctrl+K` command palette, Recharts dashboard analytics, theme support, error boundaries, and a **LinkedIn AI Search** prompt builder for natural-language job searches.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Backend** | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2 (async), Alembic, Procrastinate, `uv` |
| **Database** | PostgreSQL 16 + `pgvector`, `asyncpg` (API), `psycopg 3` (worker/queue) |
| **AI & Document Engine** | `google-genai` (structured JSON output), RenderCV, Typst, RapidFuzz, `selectolax`, `ats-scrapers`, `httpcloak` |
| **Security** | `pwdlib[argon2]`, `PyJWT`, `cryptography` (Fernet), custom DNS-resolving SSRF validator |
| **Frontend** | React 19, TypeScript 5.7, Vite 6, Tailwind CSS v4, Radix UI, TanStack Query v5, TanStack Table v8, Recharts, React Hook Form, Zod, `openapi-fetch` |
| **Testing & Quality** | `pytest`, `pytest-asyncio`, `respx`, `ruff`, `mypy`, Vitest, React Testing Library, MSW, ESLint, Prettier |
| **Infrastructure & CI/CD** | Multi-stage Dockerfiles, Docker Compose, Nginx, GitHub Actions, GHCR, Oracle Cloud VM, Cloudflare Pages |

---

## Project Structure

```text
FitPath/
├── src/app/
│   ├── main.py                      # FastAPI app factory, lifespan, CORS, /health & /ready probes
│   ├── cli.py                       # Management CLI (`fitpath` entrypoint)
│   ├── config.py                    # Pydantic Settings & DB URL normalization (asyncpg / psycopg)
│   ├── shared/                      # Cross-cutting: UoW, SSRF, Fernet encryption, HTTP client, worker runtime
│   └── modules/                     # Clean Architecture bounded contexts (domain / application / infrastructure / api)
│       ├── auth/                    # Argon2id, JWT, rotating refresh token families, lockout
│       ├── companies/               # Company directory, alias normalization, logo resolution
│       ├── sources/                 # 145 providers (ATS, company sites & boards), URL detection, scanning, backoff, anomaly guard
│       ├── jobs/                    # Normalization, L1–L5 deduplication, tombstones, canonical lifecycle
│       ├── filtering/               # 7-rule deterministic engine, YAML taxonomies, Fitpathy AI evaluator
│       └── applications/            # Board/tracker, interviews, prompt renderer, RenderCV + Typst PDF engine
├── frontend/
│   ├── src/
│   │   ├── api/                     # OpenAPI-typed client, single-flight refresh middleware, TanStack Query hooks
│   │   ├── components/              # AppShell, CommandPalette, ErrorBoundary, Radix UI primitives
│   │   ├── features/                # dashboard, jobs, applications, filters, sources, companies, linkedin-search, auth, settings
│   │   └── test/                    # Vitest + Testing Library + MSW test suite
│   └── Dockerfile                   # Node 22 build → Nginx 1.27 SPA + API reverse proxy
├── migrations/                      # Alembic async migrations (9 revisions)
├── tests/                           # unit/, providers/, api/, integration/ (real PostgreSQL + pgvector)
├── docker/                          # docker-compose.yaml, entrypoint.sh, nginx.conf
├── Dockerfile                       # Multi-stage Python 3.12 + uv + pre-warmed RenderCV/Typst cache
└── .github/workflows/deploy.yaml    # CI test gates + GHCR image build + Cloudflare Pages + Oracle Cloud deploy
```

---

## API & CLI Overview

All application endpoints live under `/api/v1` (interactive OpenAPI docs at `/docs`):

| Module | Base Path | Key Capabilities |
| :--- | :--- | :--- |
| **Health** | `/health`, `/ready` | Liveness probe & readiness probe (verifies PostgreSQL + `pgvector` extension) |
| **Auth** | `/api/v1/auth` | Login, HttpOnly cookie refresh with rotation, single/all-device logout, current user |
| **Companies** | `/api/v1/companies` | CRUD, search, alias management, automatic logo resolution |
| **Sources** | `/api/v1/sources` | Provider catalog, URL auto-detect, bulk import, global schedule update, manual scan, run logs |
| **Jobs** | `/api/v1/jobs` | Stats, filtered pagination, detail + rule breakdown, single/bulk overrides, unmerge, purge rejected |
| **Filtering** | `/api/v1/filters` | Profile CRUD, taxonomy options, live dry-run preview, async re-evaluation, AI model CRUD & Fitpathy trigger |
| **Applications** | `/api/v1/applications` | Kanban board, URL metadata extractor, job-linked & manual apps, interviews, notes, prompt render, ephemeral PDF generation |

### Management CLI (`uv run fitpath <command>`)

| Command | Description |
| :--- | :--- |
| `fitpath seed-user [--reset-password]` | Idempotently create the user account from `.env` (or reset password and revoke sessions) |
| `fitpath worker [--concurrency N]` | Run the Procrastinate background worker and periodic scheduler |
| `fitpath scan-source <UUID> [--force]` | Synchronously scan a single ATS job source for debugging or manual ingestion |
| `fitpath explain-job <UUID>` | Print extracted facts and rule-by-rule Stage-1 filtering explanation for a canonical job |
| `fitpath run-fitpathy [--max-batches N]` | Synchronously run Fitpathy AI batch evaluation on pending eligible jobs |

---

## Quick Start

### Prerequisites
- **PostgreSQL 16** with the `pgvector` extension (local Docker container or managed instance such as Neon/Azure)
- **Docker** (for containerized setup) or **Python 3.12+ (`uv`)** and **Node 22+ (`pnpm`)** for local development

### 1. Configure Environment

```bash
cp .env.example .env
```

Update `.env` with your PostgreSQL credentials (`DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and `DB_SSL=disable` for local Postgres without TLS), a 32+ char `JWT_SECRET`, and a Fernet `ENCRYPTION_KEY`:

```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

### 2. Run with Docker Compose

`docker/docker-compose.yaml` builds and starts the Nginx web frontend (`:3000`), FastAPI API (`:8000`, automatically running Alembic migrations and user seeding via `docker/entrypoint.sh`), and the Procrastinate worker:

```bash
docker compose -f docker/docker-compose.yaml up --build
```

- **Web App**: `http://localhost:3000`
- **API & Swagger UI**: `http://localhost:8000/docs`

### 3. Local Development (Hot Reload)

```bash
# Optional: start a local PostgreSQL 16 + pgvector instance
docker run -d --name fitpath-pg \
  -e POSTGRES_USER=fitpath -e POSTGRES_PASSWORD=fitpath -e POSTGRES_DB=fitpath \
  -p 5432:5432 pgvector/pgvector:pg16

# Backend setup
uv sync --frozen
uv run alembic upgrade heads
uv run fitpath seed-user

# Terminal 1 — FastAPI API
uv run uvicorn app.main:create_app --factory --reload --host 0.0.0.0 --port 8000

# Terminal 2 — Background worker & scheduler
uv run fitpath worker

# Terminal 3 — React frontend (http://localhost:5173)
cd frontend
pnpm install --frozen-lockfile
pnpm dev
```

To regenerate TypeScript API types after backend schema changes:

```bash
cd frontend && pnpm run gen:api
```

---

## Testing & CI/CD

### Backend Verification

```bash
# Static analysis & formatting
uv run ruff check src tests
uv run ruff format --check src tests
uv run mypy src

# Unit, provider fixture & API tests (no database or live network required)
uv run pytest -m "not integration" --cov=src/app --cov-report=term-missing

# Integration & migration tests (requires PostgreSQL + pgvector on port 5433)
docker run -d --name fitpath-pg-test \
  -e POSTGRES_USER=admin -e POSTGRES_PASSWORD=password -e POSTGRES_DB=fitpath_test \
  -p 5433:5432 pgvector/pgvector:pg16
uv run pytest -m integration
```

### Frontend Verification

```bash
cd frontend
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run build
```

### CI/CD Pipeline (`.github/workflows/deploy.yaml`)
Every pull request and push to `main` runs parallel backend (`ruff`, `mypy`, full `pytest` suite against a live `pgvector/pgvector:pg16` service container) and frontend (`tsc`, `eslint`, `vitest`, `vite build`) quality gates. On passing pushes to `main`:
1. Builds and pushes the multi-stage backend Docker image to **GitHub Container Registry (GHCR)** with registry build caching.
2. Builds and deploys the frontend static bundle to **Cloudflare Pages**.
3. Deploys the updated `api` and `worker` containers to **Oracle Cloud** over SSH.

---

## License

This project is licensed under the [MIT License](LICENSE).

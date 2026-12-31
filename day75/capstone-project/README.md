# Addis Eats Capstone API

**Day 75 — Backend Capstone Project**

A NestJS backend for the Addis Eats food-ordering platform. This is the final cleaned capstone project copy, based on the cumulative Day 73 application. The original Day 73 project remains unchanged.

## What the API includes

- JWT authentication with access/refresh token handling and role-based authorization.
- Restaurant, dish, user, and order resources, including resource-level ownership policies.
- Request validation, consistent HTTP errors, pagination, and API versioning under `/api/v1`.
- Image upload validation and local storage adapters.
- Socket.IO gateways for authorized order and restaurant-room events.
- BullMQ/Redis background jobs, notification processing, and maintenance tasks.
- Support-message triage with a provider abstraction and safe development fallback.
- Structured request logging, security headers, rate limits, environment validation, and OpenAPI documentation.

## Technology

Node.js, TypeScript, NestJS, Jest, Socket.IO, BullMQ, Redis, Swagger/OpenAPI, and Pino.

## Requirements

- Node.js and npm.
- Redis for background queues.
- A terminal with access to this project directory.

Docker is optional. A locally installed Redis server is sufficient.

## Run locally

From this directory:

```bash
npm ci
cp .env.example .env
```

Generate two different secrets (each at least 32 characters) and set them as `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` in `.env`. Set `SEED_PASSWORD` to a development password of at least 10 characters.

Generate a secret with:

```bash
node -p "require('crypto').randomBytes(48).toString('hex')"
```

Start Redis in one terminal:

```bash
redis-server
```

Start the API in another terminal:

```bash
npm run start:dev
```

The development application seeds its sample accounts and records during startup. Use the configured `SEED_PASSWORD` for those development accounts.

## API locations

| Resource | URL |
|---|---|
| API base | `http://127.0.0.1:3000/api/v1` |
| Swagger UI | `http://127.0.0.1:3000/docs` |
| OpenAPI JSON endpoint | `http://127.0.0.1:3000/docs-json` |
| Committed OpenAPI snapshot | [`openapi.json`](./openapi.json) |

Use Swagger's Bearer Authorize control for protected routes.

## Quality checks

```bash
npm run build
npm test -- --runInBand
```

Additional scripts are available in `scripts/` for authorization, integration, queue inspection, event-room checks, triage evaluation, and API assessment. The Postman collection and assessment evidence are maintained separately from the application source.

## Project structure

| Path | Responsibility |
|---|---|
| `src/auth/`, `src/users/` | Authentication, tokens, and user accounts |
| `src/restaurants/`, `src/dishes/` | Restaurant and menu resources |
| `src/orders/` | Order lifecycle and business rules |
| `src/support/` | Support messages and AI-assisted triage |
| `src/realtime/` | Socket.IO gateways and event contracts |
| `src/jobs/`, `src/queue/`, `src/notifications/` | Asynchronous processing |
| `src/common/`, `src/config/` | Shared policies, validation, storage, logging, and configuration |
| `test/`, `src/**/*.spec.ts` | Automated tests |

## PostgreSQL schema exercise — Day 78

The logical model is in the [Day 77 schema design](../../day77/schema-design.md). The SQL exercise is kept separately while the NestJS API still uses its in-memory repositories:

- [Day 78 SQL folder](../../day78/db/)
- [Schema](../../day78/db/01_schema.sql)
- [Repeatable seed](../../day78/db/02_seed.sql)
- [Constraint probes](../../day78/db/03_break.sql)
- [Read-only queries](../../day78/db/04_queries.sql)
- [Violation mapping](../../day78/db/violations.md)

From the repository root, create the UTF-8 database and load the schema, then load the seed:

~~~bash
createdb -E UTF8 --template=template0 --locale-provider=icu --icu-locale=am-ET addis_eats_dev && psql -d addis_eats_dev -v ON_ERROR_STOP=1 -f day78/db/01_schema.sql
psql -d addis_eats_dev -v ON_ERROR_STOP=1 -f day78/db/02_seed.sql
~~~

The SQL exercise is not wired into the running NestJS API yet. That repository-adapter integration is the planned Day 80 work; the API remains in-memory until then.

## PostgreSQL indexing and performance — Day 79

- [Query-driven index script](./db/03_indexes.sql)
- [Performance analysis and benchmark procedure](./docs/performance.md)

After loading the Day 78 schema and seed, apply the indexes from the repository root:

~~~bash
psql -d addis_eats_dev -v ON_ERROR_STOP=1 -f day75/capstone-project/db/03_indexes.sql
~~~

The indexes are prepared for the PostgreSQL schema, but the current API is not connected to them. The performance report identifies the highest-priority scan-heavy code paths and provides repeatable `EXPLAIN (ANALYZE, BUFFERS)` queries. Actual before/after timings remain pending until the PostgreSQL adapter and a representative dataset are available.

## Engineering documentation

- [DESIGN.md](./DESIGN.md) — architecture, endpoint contracts, diagrams, and decisions.
- [GAPS.md](./GAPS.md) — accepted limitations and deliberately out-of-scope work.
- [SECURITY.md](./SECURITY.md) — security controls and verification history.
- [AUDIT.md](./AUDIT.md) — API and authorization audit notes.
- [API standard](./docs/api-standard.md) and [module graph](./docs/architecture/module-graph.md).
- [Shell script guide](./SHELL-SCRIPTS.md) — what each `.sh` script does, how to run it, and its safety considerations.

## Configuration and repository hygiene

Copy `.env.example` to `.env` for local use. Real credentials, local environment files, dependency folders, compiled output, uploaded files, logs, and temporary files must not be committed. Never place real API keys, passwords, tokens, or SMTP credentials in source control.

Run destructive or state-changing test scripts only against a local development instance, not shared staging or production.


# Day 80 — PostgreSQL in the NestJS capstone

## What is now connected

The Nest application uses one process-wide `PrismaService` and a single configured connection pool. Nest connects at startup, runs `SELECT 1`, and disconnects on shutdown. `GET /api/v1/health` now checks PostgreSQL instead of always returning success.

The following repositories are persistent:

- **Users** — registration, login, refresh-token hashes, and the five development accounts.
- **Orders** — lookup, list filtering/sorting/pagination, status updates, cancellation, and order-line creation.

The order repository is the only layer that imports Prisma types. The service and policy use the existing domain types. PostgreSQL `BIGINT` values are converted to JavaScript numbers only after a safe-integer check so the existing Day 69 response contract remains unchanged.

The restaurant and dish catalog, image metadata/storage, and support-message/triage repositories remain in-memory in this in-class milestone. The Day 80 homework mini-project still requires migrating those areas and adding a real-PostgreSQL integration test for every endpoint. Do not describe this commit as the completed all-endpoint mini-project.

## Dependencies and first install

Prisma is pinned to **6.19.3** so this CommonJS Nest application can use the `prisma-client-js` generator without changing the whole project to an ESM/driver-adapter setup. The Prisma 6 documentation shows the matching `prisma@6.19.3` and `@prisma/client@6.19.3` package pair. See the [Prisma v6 setup guide](https://www.prisma.io/docs/orm/v6/overview/introduction/what-is-prisma).

The repository's package manifest has been updated, but its existing `package-lock.json` has **not** yet been regenerated. After pulling this change, run `npm install` once to update the lockfile and install the Prisma packages. Do not run `npm ci` until that lockfile update has completed. Then generate and validate the client:

~~~bash
cd day75/capstone-project
npm install
npm run prisma:validate
npm run prisma:generate
~~~

Commit the updated `package-lock.json` after npm creates it.

## Environment

Copy `.env.example` to `.env` inside `day75/capstone-project`. Set `DATABASE_URL` to the PostgreSQL database created from Day 78:

~~~dotenv
DATABASE_URL="postgresql://addis:YOUR_LOCAL_PASSWORD@127.0.0.1:5432/addis_eats_dev?schema=addis_eats"
DATABASE_POOL_MAX=10
DATABASE_POOL_TIMEOUT=10
DATABASE_CONNECT_TIMEOUT=5
~~~

Use your actual local role and password. Do not commit `.env`. The pool maximum is per Node process, not per whole deployment. For example, four API instances at 10 connections each can hold up to 40 database connections, before workers and other applications are counted.

For a managed PostgreSQL service, use TLS (for example, `sslmode=require`) and keep certificate verification enabled. Production startup rejects missing or disabled SSL modes; prefer `sslmode=verify-full` with the provider's CA certificate where the provider supports it. Do not solve certificate errors by disabling verification.

## Existing Day 78 database: baseline, do not recreate

For the database you already created and seeded on Day 78, **do not execute the baseline migration file**. The database already has its tables and data. Run the capstone reference fixture once to align restaurant/dish IDs with the existing Module 4 catalog:

~~~bash
psql -d addis_eats_dev -v ON_ERROR_STOP=1 -f day75/capstone-project/prisma/api-reference-seed.sql
~~~

If you have not applied the Day 79 index script yet, apply it once:

~~~bash
psql -d addis_eats_dev -v ON_ERROR_STOP=1 -f day75/capstone-project/db/03_indexes.sql
~~~

Then, from `day75/capstone-project`, mark the existing Day 78/79 schema as the baseline:

~~~bash
npm run prisma:baseline
~~~

That command runs `prisma migrate resolve --applied 0_init`. It records that the baseline exists; it does not rerun the migration over the populated database. This is Prisma's documented workflow for adopting Migrate on an existing database. See [Prisma v6 baselining](https://www.prisma.io/docs/orm/v6/prisma-migrate/workflows/baselining).

## Fresh database from the committed migration

For a new empty local database, create it and point `DATABASE_URL` in `.env` at it with `?schema=addis_eats`:

~~~bash
createdb -E UTF8 addis_eats_dev
psql -d addis_eats_dev -v ON_ERROR_STOP=1 -c "CREATE SCHEMA IF NOT EXISTS addis_eats;"
~~~

Create the schema before running Prisma Migrate so the configured schema exists when Prisma initializes its migration history. Then, from `day75/capstone-project`, deploy the committed baseline and load the teaching plus API-compatible fixtures:

~~~bash
npm run prisma:migrate:deploy
psql -d addis_eats_dev -v ON_ERROR_STOP=1 -f ../../day78/db/02_seed.sql
psql -d addis_eats_dev -v ON_ERROR_STOP=1 -f prisma/api-reference-seed.sql
~~~

The committed `prisma/migrations/0_init/migration.sql` is the baseline snapshot of the Day 78 schema and Day 79 indexes. For an already-populated Day 78 database, resolve it as applied; for a fresh database, deploy it. Do not run both workflows against the same database.

## Compare the mapping with live introspection

The committed Prisma schema is hand-mapped from the Day 78 SQL DDL and includes intentional camelCase/BigInt mappings. Once `DATABASE_URL` is configured, preview Prisma's read-only introspection output without overwriting the committed file:

```bash
npm run prisma:pull -- --print
```

Compare the printed `@@map`, `@map`, native timestamp types, relations, and unique names with the committed schema. Do not run plain `prisma db pull` over the committed file without first saving it: Prisma documents that `db pull` overwrites the schema file. [Prisma v6 CLI reference](https://www.prisma.io/docs/orm/v6/reference/prisma-cli-reference).

## Run and verify

With PostgreSQL running and `.env` configured:

~~~bash
npm run build
npm run start:dev
~~~

Use the unchanged Postman collection at `postman/backend-assessment.postman_collection.json`. The HTTP routes, request bodies, DTOs, response DTOs and Swagger decorators are unchanged; the order controllers now return promises because their service reads/writes are asynchronous. The health response remains `{"ok":true}` when PostgreSQL is reachable and returns 503 when it is not.

Create an order, stop the API, restart it, and retrieve the same order ID. It should still exist because the user and order rows are in PostgreSQL. The current repository commit has not been run locally against your PostgreSQL service, so Postman/build success is not claimed yet.

## Demonstrate rollback with a disposable PostgreSQL database

The integration test intentionally uses a second Prisma client to verify database state after the write fails. Its database name must contain `test`, and the test never points itself at `addis_eats_dev` by accident.

Create a disposable database:

~~~bash
createdb -E UTF8 addis_eats_test
~~~

From `day75/capstone-project`, use the test database URL for the migration and seed:

~~~bash
psql -d addis_eats_test -v ON_ERROR_STOP=1 -c "CREATE SCHEMA IF NOT EXISTS addis_eats;"
DATABASE_URL="postgresql://addis:YOUR_PASSWORD@127.0.0.1:5432/addis_eats_test?schema=addis_eats" npm run prisma:migrate:deploy
psql -d addis_eats_test -v ON_ERROR_STOP=1 -f ../../day78/db/02_seed.sql
psql -d addis_eats_test -v ON_ERROR_STOP=1 -f prisma/api-reference-seed.sql
~~~

Run the real-PostgreSQL repository tests:

~~~bash
DATABASE_TEST_URL="postgresql://addis:YOUR_PASSWORD@127.0.0.1:5432/addis_eats_test?schema=addis_eats" npm run test:pg
~~~

The rollback test inserts an order with 21 units on one line, deliberately violating the real `order_items_quantity_valid` CHECK after the parent insert has started. It verifies through a second Prisma client that the parent row was rolled back. The second test checks that a valid order and its line can be read through another client. These tests are opt-in and have not been executed in this environment.

## Database details to preserve

- IDs and santim amounts are PostgreSQL `BIGINT`; the application converts them only if they fit `Number.MAX_SAFE_INTEGER`. IDs remain numeric in the existing HTTP contract. A future API version should consider string IDs before the database approaches that limit.
- Day 78 uses `timestamptz`; Prisma DateTime fields therefore use `@db.Timestamptz(6)`.
- TeleBirr values are normalized from the accepted `09xxxxxxxx` input to the database's canonical `+2519xxxxxxxx` form before insert.
- The order and all line items are written with one interactive `$transaction`. Every write in that callback uses `tx`, not the global Prisma client. Notification queue work starts only after the repository transaction commits.
- Prisma query logging is enabled only when `NODE_ENV=development`. Query logs can include parameter values such as customer text and phone numbers; use synthetic/local data and never enable query logging with production personal data.
- Prisma's schema language does not represent every Day 78 database feature, notably the CHECK constraints and the generated `line_total_santim` expression. Those remain in the baseline SQL. The Prisma field is nullable only to keep it out of create input; PostgreSQL remains authoritative. Preserve custom SQL when adding future migrations, and review the generated migration SQL before applying it.
- The Prisma error handler maps P2002 to 409, P2003 to 422, P2025 to 404, P2000/P2004/P2011 to 422, and structured PostgreSQL SQLSTATE 23505/23503/23502/23514 to the Module 4 five-field error envelope. Pool timeout/connection overload codes P2024/P2037 and transaction conflict/deadlock P2034 return 503 for a client retry.

## Scope still open for the homework mini-project

Restaurants, dishes, support messages, support-triage audits, and image metadata still use in-memory repositories. They need Prisma repositories and real-PostgreSQL integration tests before the full Day 80 mini-project acceptance is met. Image bytes remain in the existing storage adapter and should not be moved into PostgreSQL.

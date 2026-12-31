# Day 70 — Integration audit

**Scope:** `day68/addis-eats-api`, the cumulative Module 4 NestJS application.  
**Baseline reference:** Day 69 main branch commit `38d474f`.  
**Owner:** Addis Eats API.

## Day 80 persistence update

The audit findings below describe the Day 70 baseline. As of Day 80, user and order persistence now uses Prisma/PostgreSQL. Development accounts are seeded idempotently; restaurant/dish and support/triage state remains in-memory. The current PostgreSQL setup and verification boundary is documented in [docs/database.md](./docs/database.md).

## Run the repeatable audit

The audit script scans the checked-out source rather than relying on remembered counts:

```bash
npm run audit:integration
npm run audit:integration -- --write
```

The second command writes the measured output to `AUDIT-RESULTS.md`. Keep that generated file with the assessment evidence. It records exact counts and the files containing hits; do not replace a count with an estimate. After a remediation, run the same command again and compare the before/after reports.

The scanner covers the twelve checks requested in Day 70: direct environment reads outside the main config folder, localhost literals, TODO/FIXME/XXX, console logging, the old API-key guard symbol, `forwardRef`, forbidden/not-found exception usage, raw `HttpException` use outside the global filter, money-format candidates, module graph size/import references, and Postman script syntax.

## Findings verified from the repository

| Area | Finding | Decision |
|---|---|---|
| Configuration | `ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })` already validates required secrets and optional settings at startup. A small number of provider-specific config helpers still read `process.env` as their default input. | Keep one startup validator; progressively route bootstrap settings through `ConfigService`. Provider-specific pure config functions remain isolated and testable. |
| Global concerns | Guards, interceptors, filter and validation pipe are now registered together in `AppModule`. | Keep their order explicit and covered by API checks. |
| Request ID | The middleware is registered once in `main.ts` before parsers. | Avoid registering the same middleware again through `NestModule.configure`. |
| Architecture | Feature dependencies point inward to the services they consume. The order event bus prevents OrdersService from importing a gateway. | No `forwardRef` workaround or new umbrella module is needed. |
| API standard | The written order-access rules disagreed with `OrdersController` and `OrderPolicy`. | The standard now documents authenticated order routes, courier status updates, and customer cancellation of their own PENDING order. |
| Seeding | Historical Day 70 baseline used process-local fixtures. Day 80 now inserts missing development user accounts into PostgreSQL and preserves existing users on restart; restaurant/dish fixtures remain in-memory. | Keep the user seed idempotent. Add database-aware catalog/support seeds as their repositories move to PostgreSQL. |
| Day 69 collection | The checked-in Postman export had character-split JavaScript test scripts. Password interpolation also needed JSON escaping. | Reassemble scripts, syntax-check them in `test:api:check`, and pass a JSON-encoded password in a temporary environment file. |

## Twelve checks and expected interpretation

| # | Check | Target / interpretation |
|---:|---|---|
| 1 | `process.env` outside `src/config/` | Target 0; provider config helpers outside the folder are candidates to move. |
| 2 | `localhost` / `127.0.0.1` literals in `src/` | Review each fallback; a local development default is not automatically a production defect. |
| 3 | `TODO`, `FIXME`, `XXX` | Every remaining item needs an owner or an explanation. |
| 4 | `console.log(...)` in `src/` | Target 0; use the structured logger. |
| 5 | `ApiKeyGuard` symbol | Target 0; JWT replaced the Day 59 API-key scaffold. |
| 6 | `forwardRef` symbol | Target 0; reconsider the dependency boundary if one appears. |
| 7 | `ForbiddenException` | Review intentional role/action refusals; do not replace a domain policy with ad-hoc exceptions. |
| 8 | `NotFoundException` | Review resource hiding and consistency with the API standard. |
| 9 | `HttpException` outside the global filter | Review whether a domain error type is clearer. |
| 10 | `santim`, `/ 100`, `toFixed(2)` | Candidate money-format sites; arithmetic and display formatting must not be mixed. |
| 11 | Nest module files and module-import references | Compare the generated counts with `docs/architecture/module-graph.md`. |
| 12 | Postman test/pre-request syntax errors | Target 0; every collection script is compiled by the structural checker. |

## Runtime route count

The route count comes from the running Nest application, not static grep. Capture it before the Day 75 review:

```bash
npm run start:dev 2>&1 | tee /tmp/addis-eats-startup.log
# in another terminal
grep -c 'Mapped {' /tmp/addis-eats-startup.log
grep 'Mapped {' /tmp/addis-eats-startup.log
```

Record the count and inspect every mapped route for its public/authenticated status, role and policy. Debug and concurrency-demo routes are development-only.

## What this audit does not claim

- It does not claim that the Day 69 live Newman run is green. The most recent local run returned 400 from the three setup logins, and dependent authenticated requests consequently failed. The collection and runner changes here address script encoding and JSON-safe password injection; a fresh local run is still required.
- This Day 70 audit does not verify the Day 80 database migration. Users and orders now persist through Prisma; restaurant/dish, support/triage and image-metadata repositories remain in-memory. Build, Postman and PostgreSQL integration verification for Day 80 are still pending.
- A grep hit is a review candidate, not automatically a defect. Read the line and record the reason before changing it.

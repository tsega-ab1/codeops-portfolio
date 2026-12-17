# Day 70–72 — Known gaps and handover

## Day 72 status — 2026-12-17

The following Day 72 build items are implemented in the Day 72 snapshot and have dedicated code/tests or collection assertions:

- `PATCH /api/v1/dishes/:id`: partial update DTO, dish-specific resource policy, guard and unit tests. Restaurant ownership cannot be changed in the patch.
- `POST /api/v1/auth/logout`: clears the current refresh-token hash and documents the all-device / access-token-expiry behavior.
- Order transitions: centralized transition table and 25 pairwise unit cases. Five status-to-status pairs pass; creation into PENDING is a separate lifecycle event.
- Existing Day 70 guarantees retained and asserted: nested restaurant menu `Page<T>`, order-time price/name snapshots, whole-santim values and consistent paginated collection envelopes.

**Verification result:** [CI run #7](https://github.com/tsega-ab1/codeops-portfolio/actions/runs/50019184979) passed `npm ci`, `npm run build`, 24 Jest suites / 278 tests, and the official `npm run test:api:check`. The checker reports 56 requests, 29 expected refusals and valid test/pre-request scripts. The full Newman API run has not been executed; it still requires local Redis, configured environment values, the local API and Newman. Do not report the full API collection as green until that run passes.

---

# Day 70 handover gaps (historical baseline)

These are the five highest-priority gaps at the Day 70 handover. They are deliberately specific; a gap is not closed by a comment or a green unit test.

## 1. No persistent database — P1, Module 5

**Missing:** the user, restaurant, dish, order and support repositories are in-memory implementations.  
**Consequence:** records disappear when the API process restarts; a second worker process cannot share the same application state.  
**Next action:** replace the repository implementations behind their existing interfaces with persistent adapters. Add migrations and an idempotent seed that upserts by stable keys and can be run twice.

## 2. Day 69 live API collection is not yet verified green — P0, before Day 75

**Missing:** a successful full Newman run with the final local environment.  
**Evidence:** the latest local run reached all 46 requests but the three setup login requests returned 400; most later failures were cascades from the missing access tokens. An earlier direct JSON login attempt returned 401 Invalid credentials, so the password/account diagnosis was not conclusively settled.  
**Next action:** pull the Day 70 commit, restart the local API with the same `SEED_PASSWORD` exported as `TEST_PASSWORD`, run `npm run test:api:check` and `npm run test:api`, then investigate any first failing request before reading downstream failures. Do not run the full collection against shared staging or production.

## 3. Rate-limit counters are process-local — P1, before horizontal scaling

**Missing:** shared throttler storage. `ThrottlerModule` is configured with the default in-memory storage; Redis is used by BullMQ but is not the throttler's storage adapter.  
**Consequence:** with multiple API instances, each instance maintains its own counter and the effective limit can multiply.  
**Next action:** add a Redis-backed throttler storage adapter, define outage behavior, and test the limit across two API instances.

## 4. No application-level integration test suite — P1, Module 6

**Missing:** a deterministic end-to-end test that boots the Nest application and exercises the real module graph with disposable infrastructure. The `test/` directory currently contains the Jest e2e configuration but no e2e spec.  
**Consequence:** unit specs and the Postman collection cover important behavior, but do not yet prove all providers, middleware, Redis jobs and HTTP routes work together in a clean automated test.  
**Next action:** add e2e specs with isolated repositories/Redis and explicit setup/teardown. Keep the Postman suite as a separate black-box regression layer.

## 5. Queue outage is best-effort, not durable — accepted risk, revisit in Module 7

**Missing:** durable retry while Redis is unavailable.  
**Consequence:** when queue submission fails or times out, order creation still succeeds and confirmation falls back to an in-process send. That fallback avoids breaking the purchase, but it has no queue retry or durable guarantee if the process also fails.  
**Next action:** retain the documented business decision for now; add operational alerting and provider-side idempotency. Revisit once persistence and separate worker deployment are available.

## Accepted architecture decisions

- Development users and demo records are seeded during application startup because the stores are process-local. A standalone `npm run seed` would seed a process that exits and would not persist anything; it is intentionally not advertised.
- The real AI provider, SMTP delivery and object storage are interfaces with local/fake implementations. Production wiring still needs credentials, DNS and infrastructure.
- The in-process event bus and the current single-process worker arrangement are teaching-stage choices. They are not multi-instance guarantees.

Revisit this list after each capstone build day. Change an entry only when code and a repeatable check prove it is closed.

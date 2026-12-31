# Addis Eats API — Accepted Gaps and Assessment Handover

## Current status — Day 80 / 2026-12-31

The Day 74 implementation and verification record below is historical. Day 80 now connects the users and orders repositories to PostgreSQL through Prisma; see [docs/database.md](./docs/database.md) for the current setup and boundaries.

The following Day 72–73 implementation items are complete and verified in Day 73 CI. Day 74 adds documentation and observability work without changing the feature scope:

- POST /orders requires customer or staff role. Courier and restaurant roles are explicitly refused (403).
- Dish PATCH has resource-level ownership policy; cross-restaurant update is refused (403), and restaurantId mass assignment is refused (400).
- The route/role matrix completed 46 HTTP checks with zero failures.
- Security attacks 1–13 passed, including cross-restaurant dish edit, PATCH mass assignment and 200-parent menu enumeration (four 200 responses, 196 clean 404s, zero 500s).
- Dish live updates reach only the authenticated owning restaurant's Socket.IO room. CI connected Yod and a separate staff account simultaneously, changed and restored dish 1, and proved the staff socket received no dish.updated event.
- Order status changes are published to authorized realtime rooms and enqueue a BullMQ status-email job through a separate listener/worker path.
- CI run #10 passed build, 26 Jest suites / 290 tests, Postman structural checks, the authorization matrix, security attacks, the live two-client socket test and full Newman: 62 requests, 66 assertions, zero failures.


### Day 74 verification status — automated checks complete

GitHub Actions [Day 74 run #69](https://github.com/tsega-ab1/codeops-portfolio/actions/runs/50049122097) passed on the merged PR #15 revision:

- Nest build and syntax checks passed.
- Jest: 26 suites / 292 tests passed.
- Postman collection structure check passed.
- Generated OpenAPI matched the committed 27-operation contract.
- Live request-to-worker trace passed: the same requestId appeared from HTTP request through queue, email delivery and job completion; no token, email or phone was found in the application log.
- Authorization matrix: 46 calls, zero failures.
- Restaurant-only Socket.IO dish update check passed.
- Security attacks 1–13 and additional checks passed.
- Newman: 62 requests / 66 assertions / zero failures.

The silent README test by another person and the two timed human rehearsals remain manual tasks. They are deliberately not marked complete because CI cannot perform them. Record the observer and both rehearsal times in `day74-checklist.md`.

## Remaining accepted gaps — with rationale

| Kind | Gap / reason | Next owner |
|---|---|---|
| Planned scope — partially complete | Users and orders now persist through Prisma/PostgreSQL. Restaurant, dish, support/triage and image-metadata repositories remain in-memory; the full homework mini-project is not complete. | Day 80 mini-project |
| Known limitation | Refresh-token revocation is per user, not per device. There is one stored refresh hash, so logging out on one device logs out all devices. Per-session token storage is a later auth enhancement. | Future auth hardening |
| Known limitation | Throttler counters are process-local memory. BullMQ uses Redis, but the HTTP throttler does not yet use a shared Redis store. Limits can multiply across multiple API instances. | Module 7 / scaling |
| Known limitation | A status-change queue insertion failure is logged and does not fail the status update. Unlike the order-confirmation path, no in-process status-email fallback exists; a status email may be missed if Redis is unavailable at transition time. | Reliability follow-up |
| Accepted risk | There is no end-to-end Jest suite booting the full Nest application graph with disposable infrastructure. CI runs the real built application, live scripts and Newman, but those are not a substitute for a repeatable test:e2e suite. | Module 6 |
| Considered and refused | Dish price/availability events are not broadcast to customers. Customers can fetch the public menu when needed; a global/customer-room event would add noise and disclose restaurant operational changes to clients that are not watching a menu. | No implementation planned |
| Deliberately out of scope | Payment-provider settlement and a production payment ledger are not part of Module 4. | Later product scope |

The Day 72–73 code/document divergences have been closed. Section 7 in DESIGN.md records the closure; the items above are accepted scope or architecture limitations, not unfinished endpoint patches.

---

# Day 70 handover gaps (historical baseline)

These are the five highest-priority gaps at the Day 70 handover. They are deliberately specific; a gap is not closed by a comment or a green unit test.

## 1. Persistence is partial — P1, Day 80 mini-project

**Completed:** Prisma/PostgreSQL now backs the user and order repositories. Order creation writes the parent and order lines in one transaction; order list filtering and pagination execute in the database.

**Still missing:** restaurant, dish, support-message, support-triage-audit and image-metadata repositories remain in-memory. Uploaded image bytes continue to use the storage adapter.

**Consequence:** users and orders survive an API restart; catalog edits and support messages do not yet have database durability. Not every endpoint is backed by PostgreSQL.

**Next action:** implement the remaining repositories against the Day 78 schema, preserve the existing HTTP DTOs, add one real-PostgreSQL integration test per endpoint, and verify the unchanged Day 69 Postman collection.

## 2. Day 69 live API collection — historically open at Day 70, closed by Day 73

**Historical Day 70 gap:** a successful full Newman run with the final local environment.  
**Evidence:** the latest local run reached all 46 requests but the three setup login requests returned 400; most later failures were cascades from the missing access tokens. An earlier direct JSON login attempt returned 401 Invalid credentials, so the password/account diagnosis was not conclusively settled.  
**Closure evidence (Day 73):** GitHub Actions run #10 completed the full Newman collection with 62 requests, 66 assertions and zero failures. This historical gap is closed; rerun it only as part of the Day 74 final check. Never run the full collection against shared staging or production.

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

- Development accounts are now inserted idempotently into PostgreSQL during Nest startup: existing accounts and refresh-token hashes are preserved. Restaurant/dish demo records still come from their in-memory repositories. A standalone `npm run seed` is not advertised because the remaining process-local fixtures do not form a durable database seed.
- The real AI provider, SMTP delivery and object storage are interfaces with local/fake implementations. Production wiring still needs credentials, DNS and infrastructure.
- The in-process event bus and the current single-process worker arrangement are teaching-stage choices. They are not multi-instance guarantees.

Revisit this list after each capstone build day. Change an entry only when code and a repeatable check prove it is closed.

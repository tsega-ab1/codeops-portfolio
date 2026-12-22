# Day 74 — Historical Design Closure Record

This file preserves completed Day 72–74 design/code closure evidence and verification results. These entries are historical records, not open work items. DESIGN.md Section 7 is kept free of unresolved rows as required by the Day 74 handover.

## Completed closure evidence

All Day 72 and Day 73 implementation divergences identified during the capstone have been resolved. The rows below are historical closure evidence, not open implementation work.

### Day 72 — closed

| Item | Closure evidence | Status |
|---|---|---|
| Nested restaurant menu route | Present in the Day 70 baseline; parent existence is checked and response remains `Page<Dish>`. | Closed |
| Dish update endpoint | `PATCH /dishes/{id}` uses an optional-field DTO, immutable `restaurantId`, `DishPolicy`, `DishManageGuard` and `@CurrentDish()`. | Closed |
| Logout endpoint | `POST /auth/logout` returns 204 and clears the user's current refresh-token hash. | Closed |
| Price snapshots and status transitions | Order-line name/price snapshots and integer santim were already present; Day 72 extracted and tested the transition table. Five status-to-status transitions are legal. | Closed |

### Day 73 — closed

| Item | Closure evidence | Status |
|---|---|---|
| Order creation authorization | `POST /orders` is customer/staff only; courier and restaurant roles receive 403, unauthenticated callers 401. | Closed |
| Dish update authorization | Staff may update any dish; a restaurant user may update only a dish belonging to their restaurant. | Closed |
| PATCH mass assignment | `UpdateDishDto` exposes only `name` and `priceSantim`; attempts to set `restaurantId` are rejected with 400. | Closed |
| Authorization matrix | 45 role-by-route cells plus one cross-tenant check: 46 calls, zero failures. | Verified in Day 73 CI |
| Security regression | Original attacks 1–10 plus Day 73 attacks 11–13 and additional checks passed. | Verified in Day 73 CI |
| Dish live update | `dish.updated` is published only to the owning `restaurant:{id}` room; the two-client CI check confirmed staff did not receive the event. | Verified in Day 73 CI |
| Order status notification | The order service emits a domain event; gateway and notification listener consume it independently; the listener queues a minimal BullMQ job. | Closed |

### Day 74 — documentation and observability closure

- The first Day 72–73 snapshot contained 24 operations and omitted the three existing support-message routes. Day 74 adds those routes, their DTO/response schemas and a first-class `support` tag, alongside `auth` and `health` tags; duplicate Bearer declarations are removed.
- `openapi.json` remains the generated contract and must be regenerated with `npm run export:openapi`; the Day 74 CI check compares the generated result with the committed snapshot.
- The order-created log no longer serializes the complete order object. The safe request ID is carried into the confirmation queue payload, then emitted by worker start, delivery and job completion/failure logs.
- Redaction covers authorization/cookie headers, passwords, email addresses, access/refresh tokens and phone fields. The live correlation script checks for common credential/contact leaks.
- `demo.md` contains the eight-step assessment sequence, fallback and six prepared answers. `day74-checklist.md` records the clean-clone, docs, logs, observer and rehearsal checks.

### Accepted limitations — tracked in GAPS.md

- Repositories remain in-memory; persistence and durable cross-process state belong to Module 5.
- Refresh-token revocation is per user rather than per device.
- HTTP throttler counters are process-local; BullMQ's Redis connection is not the throttler's shared store.
- A status-change notification can be missed if its queue insertion fails during a Redis outage; the status update itself remains successful.
- There is no full Nest application-graph Jest E2E suite yet. The real API, live scripts and Newman checks do not replace that suite.
- Customer-facing menu-change broadcasts and payment-provider settlement are deliberately not implemented in this module.

**Section 7 status:** no unresolved code/document divergence remains at the Day 74 handover. New scope is not added to this section; accepted omissions belong in `GAPS.md`.

### Verification baseline

**Day 73 CI run #10** passed the original capstone baseline:

- 26 Jest suites / 290 tests.
- 46 authorization calls / zero failures.
- 13 security attacks plus additional security checks.
- Live two-client Socket.IO dish-room isolation check.
- 62 Newman requests / 66 assertions / zero failures.

**Day 74 CI run #69** passed on the merged assessment-handover revision:

- 26 Jest suites / 292 tests.
- The generated OpenAPI document matched the committed 27-operation contract.
- The order request ID was traced through the confirmation job and worker; the log contained no token, email or phone leakage.
- 46 authorization calls, live dish-room isolation, and all 13 security attacks plus additional checks passed.
- Newman: 62 requests / 66 assertions / zero failures.

The Day 74 workflow is [run #69](https://github.com/tsega-ab1/codeops-portfolio/actions/runs/50049122097). Human README observation and timed presentation rehearsals remain in `day74-checklist.md`; CI does not claim those have happened.

# Day 73 — Capstone Build II checklist

## Authorization and security

- [x] POST /orders is restricted to customer and staff roles; couriers and restaurants receive 403.
- [x] PATCH /dishes/:id is role- and resource-protected; a restaurant cannot change another restaurant's dish.
- [x] PATCH mass assignment of restaurantId is rejected with 400.
- [x] scripts/authz-matrix.sh runs 45 role-by-route cells plus one explicit cross-tenant dish check: 46 calls, zero failures.
- [x] Original attacks 1–10 rerun and attacks 11–13 added; all thirteen passed.
- [x] Additional request-size, rate-limit, health, CORS, generic error, headers and mass-assignment checks passed.
- [x] SECURITY.md preserves the Day 63 evidence and appends the dated Day 73 run.

## Events, realtime and jobs

- [x] OrdersService emits an order-status domain event with previous and next status; the service imports neither gateway nor queue.
- [x] A separate gateway listener pushes order status to authorized order/customer/courier rooms.
- [x] A separate notification listener enqueues a minimal BullMQ status job; the worker resolves the order and delivers an idempotent customer email.
- [x] Dish updates emit a domain event and the gateway targets only restaurant:{restaurantId}.
- [x] Live two-client check: the restaurant socket receives the update, the separate staff socket does not; the original seeded dish price is restored.
- [x] Logout and image replacement do not emit unnecessary live updates or notifications.
- [x] Customer menu broadcasts are intentionally not implemented.

## Verification — CI run #6

- [x] npm ci.
- [x] Shell and Node script syntax checks, including scripts/dish-room-demo.mjs.
- [x] npm run build.
- [x] Jest: 26 suites, 290 tests passed.
- [x] npm run test:api:check: 62 requests, 32 expected refusals, scripts parse.
- [x] Authorization matrix: 46 calls, zero failures.
- [x] Security: attacks 1–13 and extra checks passed.
- [x] Socket.IO two-client room targeting passed.
- [x] Newman: 62 requests, 66 assertions, zero failures.

## Day 74 handover

- [ ] Final Swagger text and error response descriptions.
- [ ] Confirm structured logs for the new routes and worker.
- [ ] Verify README instructions from a clean clone.
- [ ] Finalize DESIGN.md diagrams and endpoint inventory against OpenAPI.
- [ ] Rehearse the eight-step Day 75 demonstration twice.
- [ ] No new feature work unless it closes a correctness/security failure.

## Accepted limitations carried forward

- In-memory repositories; persistence belongs to Module 5.
- Refresh-token revocation is per-user, not per-device.
- HTTP throttler counters are process-local; Redis is not its shared store.
- A failed status-notification enqueue is logged but has no in-process email fallback.
- No full Nest application Jest e2e suite yet.
- Payments and customer-facing menu-change events are intentionally out of scope.

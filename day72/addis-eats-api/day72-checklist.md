# Day 72 — Capstone Build I checklist

## Implementation items

- [x] `GET /restaurants/:id/dishes` was already present in the Day 70 baseline; keep the parent-existence check and `Page<Dish>` response.
- [x] `PATCH /dishes/:id` with optional fields, validation, Swagger contract and immutable `restaurantId`.
- [x] `DishPolicy`: staff may manage any dish; a restaurant user may manage only a dish whose `restaurantId` matches the token. Other roles fail closed.
- [x] `POST /auth/logout` returning 204 and clearing the user's refresh-token hash.
- [x] Preserve the Day 70 order-time name/price snapshot; add a regression request proving that later menu-price changes do not alter an existing order.
- [x] Keep order transitions as data and test all 25 status pairs.
- [x] Preserve the existing `Page<T> = { items, total, limit, offset }` collection contract; add response-shape assertions.
- [x] Preserve whole-santim money values; add integer assertions to dish and order responses.

## Transition-count clarification

The five existing statuses create 25 current/next pairs. The Day 71 diagram and the supplied transition table define **five** legal status-to-status pairs:

- PENDING → PREPARING or CANCELLED
- PREPARING → ON_THE_WAY or CANCELLED
- ON_THE_WAY → DELIVERED

The sixth arrow in the diagram is initial state → PENDING (order creation), not one of the 25 status pairs. The implementation and tests preserve this actual contract rather than adding a sixth undocumented transition.

## Verification

The repository includes [Day 72 backend checks](../../.github/workflows/day72-backend-ci.yml), merged into `main`. [CI run #7](https://github.com/tsega-ab1/codeops-portfolio/actions/runs/50019184979) completed successfully for this full Day 72 snapshot. The full Newman API run remains a separate local verification.

- [x] Postman collection parses as Postman v2.1 JSON.
- [x] All 56 requests have test scripts.
- [x] 29 of 56 requests are marked as expected refusals (more than half).
- [x] All Postman test and pre-request scripts pass JavaScript syntax parsing.
- [x] No JWT-like token is present in the collection; example environment secret/token values are empty.
- [x] Run `npm ci` in CI.
- [x] Run `npm run build` in CI.
- [x] Run `npm test -- --runInBand` in CI — 24 suites and 278 tests passed.
- [x] Run `npm run test:api:check` in CI — 56 requests, 29 expected refusals, scripts parse.
- [ ] Run the full Newman collection with local Redis, `.env`, local Postman environment and `TEST_PASSWORD`.
- [ ] Verify a fresh clean clone.
- [ ] Record actual output and mark only observed runtime checks as passed.

## Branches and change isolation

- `day-72/dish-patch` — policy-protected dish PATCH.
- `day-72/auth-logout` — refresh-token revocation endpoint.
- `day-72/order-transition-table` — transition table and 25 pairwise tests.
- `day-72/submission-docs` — Day 72 design, contract and handover update.

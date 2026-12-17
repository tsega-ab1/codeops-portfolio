# Day 73 — Demonstration steps

Run these steps against the local development API only. Use the local seed accounts created at startup. Set the same password in .env and TEST_PASSWORD.

## 1. Start infrastructure

Configure .env with distinct 32+ character JWT secrets, a seed password of at least 10 characters, and THROTTLE_STRICT_LIMIT=16. Start Redis with redis-server in one terminal (Docker is not required when Redis is installed), then start the API in another terminal with npm run start:dev.

Set the test password to the same value as SEED_PASSWORD and use one consistent loopback address: BASE_URL=http://127.0.0.1:3000/api/v1.

## 2. Show the role matrix

Run bash scripts/authz-matrix.sh.

Expected: 46 checks, zero failures. Highlight customer/staff-only order creation, the assigned courier order read/update, the restaurant owner's dish update and the cross-restaurant 403.

## 3. Run the security regression suite

Run bash attack.sh --write.

Expected: original attacks 1–10 and new attacks 11–13 pass. The new checks cover cross-tenant dish edits, PATCH mass assignment and enumeration of 200 restaurant-menu parent IDs. Inspect the appended Day 73 section in SECURITY.md.

## 4. Demonstrate restaurant-only live menu updates

Run node scripts/dish-room-demo.mjs.

The script opens two authenticated Socket.IO clients: Yod's restaurant account and a separate staff account. It changes dish 1's price, proves the event reaches the restaurant room and not the staff socket, then restores the original price.

## 5. Demonstrate order status and queued notification

Use a customer token to create an order, then use a staff token to advance its status with PATCH /api/v1/orders/{id}/status.

Connect an order watcher using the customer access token. The gateway sends the status to authorized rooms; the independent notification listener enqueues an order-status-changed job for the worker. The queue processor resolves the customer and sends a status email. A Redis enqueue failure is logged and does not fail the status update; that is a documented reliability limitation.

## 6. Run the full collection

Copy postman/local.postman_environment.example.json to postman/local.postman_environment.json. Set baseUrl to http://127.0.0.1:3000/api/v1, then run npm run test:api:check and npm run test:api.

Expected: 62 requests, 66 assertions, zero failures.

## 7. Review the handover

Read DESIGN.md, GAPS.md and SECURITY.md. Confirm that the remaining items are accepted limitations or Day 74 polish tasks.

## 8. Prepare Day 75

Rehearse the sequence twice from a clean clone. Do not add features during Day 74 rehearsal; fix only reproducible correctness or security failures.

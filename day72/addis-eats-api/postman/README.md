# Day 69 — Postman API regression suite

This folder contains a Postman Collection v2.1 export and empty environment templates for the Day 68 Addis Eats NestJS API.

## Collection structure

- **00 Setup** — log in as the seeded customer, second customer and staff accounts; tokens are saved only to the selected local environment.
- **01 Public browse** — health, restaurants, dishes, nested menus and delivery fees. IDs are captured from live API responses.
- **02 Orders** — create fresh orders, read and list them, verify a stranger receives 404, and test the cancellation state policy.
- **03 Async support** — submit a support message and poll for `CLASSIFIED` or `FALLBACK` with a finite retry count.
- **04 Access control** — assert expected 400, 401, 403, 404, 409 and 422 refusals, including the standard error body.
- **05 Security** — local-only checks for a 5 MB body, rejected CORS origin, generic 500 response and login throttling.

There are **46 request definitions**; **23 are expected refusals**. Record IDs used by requests are derived from API responses rather than fixed database IDs.

## 1. Prepare a disposable LOCAL API

From `day68/addis-eats-api`:

```bash
npm ci
cp .env.example .env
```

Set in your untracked `.env`:
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`: different random values, at least 32 characters each.
- `SEED_PASSWORD`: a development password of at least 10 characters.
- `REDIS_URL=redis://127.0.0.1:6379` and ensure local Redis is running.
- `THROTTLE_STRICT_LIMIT=8` for this collection.

The seeded accounts are `almaz@example.et`, `dawit@example.et` and `staff@example.et`; all use the local `SEED_PASSWORD`. Development accounts do not exist in production.

Start Redis if needed:

```bash
docker run -d --name addis-redis -p 127.0.0.1:6379:6379 redis:7-alpine
```

Then start the API in development mode:

```bash
npm run start:dev
```

Keep the local server running. Queue checks need Redis and the debug-exception request needs development mode.

## 2. Configure Postman

Copy the example environment to its real, ignored filename:

```bash
cp postman/local.postman_environment.example.json postman/local.postman_environment.json
```

Import the collection and local environment into Postman and select **Addis Eats — Local**. For a Newman run, the repository runner injects the password at runtime; do not put it in the exported environment JSON or commit it.

The staging template intentionally uses `staging.example.invalid`. Replace it only with a staging URL you own and are authorised to test.

## 3. Run with Newman

Install Newman and its HTML extra reporter globally:

```bash
npm install -g newman newman-reporter-htmlextra
```

Load the same password from your untracked `.env` without printing it, then run:

```bash
export TEST_PASSWORD="$(node -e 'require("dotenv").config(); process.stdout.write(process.env.SEED_PASSWORD || "")')"
test -n "$TEST_PASSWORD" || { echo "SEED_PASSWORD is missing from .env"; exit 1; }
npm run test:api:check
npm run test:api
```

The runner uses a 250 ms request interval for bounded asynchronous polling, writes `reports/api-tests.html`, and returns non-zero if an assertion fails.

### Why the throttle limit is 8

The collection makes three successful seed logins, then six deliberately wrong logins. With `THROTTLE_STRICT_LIMIT=8`, the first five bad attempts return 401 and the sixth (ninth total login attempt) returns 429 with `Retry-After`. Restart the local API before each full run because the in-memory throttler retains attempts during its 15-minute window.

## 4. Local and staging rules

The full collection is **LOCAL ONLY**: it creates and cancels orders, creates support messages, sends a 5 MB request, calls a development-only error route and consumes the login throttle bucket.

Do not run the full collection against shared staging. A controlled disposable staging instance may use only the read-only **01 Public browse** folder after you configure your own URL and access rules. Do not add a production environment.

## 5. OpenAPI import and known limits

The checked-in `openapi.json` predates Day 68 and does not include the support-message routes. Regenerate it after pulling this project:

```bash
npm run export:openapi
```

Then use **Postman → Import → File** to import `openapi.json` into a temporary collection. Merge any new routes into the curated folders; do not replace the assertions here. The current checked-in export is not a complete Day 69 import.

The token refusal request uses an intentionally invalid dummy token, not a real expired JWT. The production-only `GET /docs` absence check is omitted from the local suite. WebSocket behaviour remains covered by the Day 66 WebSocket matrix, not this HTTP collection.

Run the structural check with `npm run test:api:check`.


The runner writes a temporary copy of the local environment with a `seedPasswordJson` value produced by `JSON.stringify`. The three login request bodies use that variable as an unquoted JSON value, so passwords containing quotes, backslashes or control characters do not corrupt the raw request JSON. The temporary file is created with owner-only permissions and removed on exit; the password is not added to the committed collection or the local environment file.

# Day 74 — Addis Eats assessment demonstration

**Target duration:** 8–10 minutes. The command sequence below is a rehearsal script, not evidence that a human rehearsal has been completed. Run it twice with a stopwatch; record both times in `day74-checklist.md`.

## Before the assessor arrives

From `day74/addis-eats-api`:

```bash
npm ci
cp .env.example .env
```

Set unique `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values (32+ characters each), and `SEED_PASSWORD` (10+ characters) in `.env`. Start a local Redis server; Docker is not needed:

```bash
sudo systemctl start redis-server
redis-cli ping
npm run start:dev 2>&1 | tee /tmp/addis-eats-day74.log
```

The API creates the development accounts and sample records during application startup. There is no separate `npm run seed` command. Use the same password from `SEED_PASSWORD` for the five development accounts.

Prepare the local Newman environment before rehearsing step 8:

```bash
cp postman/local.postman_environment.example.json postman/local.postman_environment.json
node -e 'const fs=require("node:fs"); const p="postman/local.postman_environment.json"; const e=JSON.parse(fs.readFileSync(p,"utf8")); const b=e.values.find(v=>v.key==="baseUrl"); b.value="http://127.0.0.1:3000/api/v1"; fs.writeFileSync(p, JSON.stringify(e,null,2)+"\n");'
```

Install Newman and its HTML reporter if they are not available: `npm install -g newman newman-reporter-htmlextra`.

Keep the API terminal open. Open a second terminal in this folder and load the environment for the demo:

```bash
set -a
. ./.env
set +a
export TEST_PASSWORD="$SEED_PASSWORD"
export BASE_URL="http://127.0.0.1:3000/api/v1"
export APP_LOG="/tmp/addis-eats-day74.log"
```

## The eight steps

| # | Do | Say | Evidence |
|---:|---|---|---|
| 1 | Open `http://127.0.0.1:3000/docs`; expand Auth, Orders and Dishes. Use Authorize after login. | “This is the generated API contract; the request examples and refusal responses are part of it.” | Swagger groups, examples, response schemas, Bearer scheme. |
| 2 | Log in as Almaz and create an order using the HTTP client/Postman collection. | “The server derives ownership and the total; the client sends dish lines, not a total.” | HTTP 201 and a Location header. |
| 3 | Run the request trace check: `node scripts/log-correlation-demo.mjs`. | “One request ID is carried from the HTTP request into the queued email job and worker logs.” | Six log events share one `requestId`; no token, email or phone in the log. |
| 4 | Log in as Dawit and request Almaz’s order ID. | “The API returns 404 rather than revealing that another customer’s order exists.” | The same hidden-resource response used for a nonexistent order. |
| 5 | Create a harmless text file named `/tmp/shell.php`. Authenticate as the seeded restaurant account (`abyssinia@example.et`, linked to restaurant 1), because Almaz is a customer and is correctly refused by the role guard before upload validation: | “The API judges the bytes, not the extension or the multipart MIME label.” | HTTP 422. |
| 6 | Run `node scripts/dish-room-demo.mjs`. | “The owning restaurant receives the dish update; the unrelated staff socket does not.” | Live two-client Socket.IO room check. |
| 7 | Show `./tmp/mail` and the worker log lines for the order. | “Email delivery happens off the request path; the worker retries provider failures and keeps failed jobs inspectable.” | Rendered email file, job started/sent/completed lines. |
| 8 | Run `npm run test:api`. | “The same contract is exercised as a black-box client; the latest verified collection has 62 requests and 66 assertions.” | Newman report and exit code 0. |

### Step 4 — exact shell commands

The order ID comes from step 2. Set it explicitly before running the commands:

```bash
ALMAZ_TOKEN=$(curl -fsS "$BASE_URL/auth/login" \
  -H 'content-type: application/json' \
  -d "{\"email\":\"almaz@example.et\",\"password\":\"$TEST_PASSWORD\"}" | jq -r .accessToken)

DAWIT_TOKEN=$(curl -fsS "$BASE_URL/auth/login" \
  -H 'content-type: application/json' \
  -d "{\"email\":\"dawit@example.et\",\"password\":\"$TEST_PASSWORD\"}" | jq -r .accessToken)

ORDER_ID=1 # replace with the order id created in step 2
curl -i "$BASE_URL/orders/$ORDER_ID" \
  -H "Authorization: Bearer $DAWIT_TOKEN"
```

### Step 5 — exact upload refusal

```bash
YOD_TOKEN=$(curl -fsS "$BASE_URL/auth/login" -H 'content-type: application/json' -d '{"email":"abyssinia@example.et","password":"'"$TEST_PASSWORD"'"}' | jq -r .accessToken)
printf '%s\n' '<?php echo "not an image";' > /tmp/shell.php
curl -i -X POST "$BASE_URL/dishes/1/image" \
  -H "Authorization: Bearer $YOD_TOKEN" \
  -F 'file=@/tmp/shell.php;filename=shell.jpg;type=image/jpeg'
```

Use a seeded restaurant-role token (not Almaz’s customer token) for a successful dish update in step 6; the existing `dish-room-demo.mjs` script manages its own Yod/staff test accounts.

## Fallback if the live API will not start

Do not debug indefinitely in front of the assessor. Open the repository root, show the successful [Day 74 CI run #69](https://github.com/tsega-ab1/codeops-portfolio/actions/runs/50049122097), the committed OpenAPI document, `DESIGN.md`, `GAPS.md`, and the latest security record. Explain which runtime step failed and how you would isolate it.

## Six assessment questions

**1. What proves the API documentation is finished?**  
A developer who did not build the API can authenticate, construct a valid request, understand its response schema and see the expected refusal cases from `/docs`, without reading the source.

**2. How does an order confirmation get traced through the logs?**  
The HTTP edge assigns or accepts a safe `x-request-id`. The order service logs structured identifiers; the notification job payload carries that same ID; the worker and completion/failure logs read it back. The payload contains IDs and the correlation value, not the order or the customer’s contact details.

**3. Why stay silent during the README test?**  
Explaining a missing step hides a documentation defect. Every instruction the observer needs to hear belongs in the README so a clean-clone reader can succeed without the author.

**4. Where can a Section 7 divergence go?**  
It can be struck through when the code now agrees, moved to `GAPS.md` when the implementation is deliberately deferred, or removed after correcting an aspirational/wrong design statement. Section 7 should contain no unresolved rows.

**5. What do you do when the demo fails?**  
Read the error, state the likely layer in one sentence, and use the prepared fallback rather than improvising a risky code change. Record the failure for follow-up.

**6. What would you change?**  
I would add per-device refresh-token sessions so a user can revoke one lost device without logging out everywhere. I would also add persistent repositories and a transactional outbox before claiming multi-instance durability.

## Rehearsal record

- First run: ______ minutes ______ seconds. Problems found: ____________________
- Fixes limited to documentation/setup: _______________________________________
- Second run: ______ minutes ______ seconds. Target: under 10 minutes.
- Observer name/date and silent README result: ________________________________

Do not mark these as complete until the runs and observer test have actually happened.

# Historical Implementation Notes — Addis Eats API

This file preserves the longer technical narrative that previously occupied the project README. It is retained for reference, not as the current getting-started guide. For the supported Day 74 setup and verification workflow, follow [the project README](../README.md). Historical sections describe implementation milestones; use the current folder commands and the Day 74 checklist for assessment preparation.

---

# Addis Eats API — Backend Capstone (Day 74)

NestJS backend for the Module 4 capstone. This folder is the cumulative Day 72–73 implementation snapshot with Day 74 documentation and assessment handover; earlier day folders remain unchanged. Setup: npm ci, copy .env.example to .env, set distinct JWT_ACCESS_SECRET and JWT_REFRESH_SECRET values (32+ characters each), set SEED_PASSWORD (10+ characters), start local Redis, then run npm run start:dev. Development data is created during application startup.

Base URL: http://127.0.0.1:3000/api/v1

## Day 73 implementation record

- POST /orders is now customer/staff only. Courier and restaurant accounts receive 403; unauthenticated callers receive 401.
- The route/role authorization matrix is executable at scripts/authz-matrix.sh. It checks 45 role-by-route cells plus one explicit cross-restaurant dish check.
- The Day 63 security runner now covers thirteen attacks: the ten original cases plus cross-tenant dish update, PATCH mass assignment and enumeration of 200 restaurant-menu parent IDs.
- Dish PATCH emits dish.updated, delivered only to the owning restaurant:{id} Socket.IO room.
- Order status changes carry the previous and next status. The gateway publishes to authorized order rooms; a separate notification listener enqueues an idempotent BullMQ status-email job. The request handler does not await email delivery.
- Logout and image replacement emit no unnecessary live event or notification. Dish price changes are restaurant-only; customers do not receive menu-change broadcasts.

Read DESIGN.md for the architecture and endpoint inventory, [docs/day74-closure-record.md](docs/day74-closure-record.md) for completed design closure evidence, day73-checklist.md for the Day 73 acceptance record, demo.md for the Day 74 assessment demonstration, day74-checklist.md for Day 74 readiness, GAPS.md for accepted limitations, and SECURITY.md for the dated security history.

## Day 73 verification baseline — CI run #10

GitHub Actions run #10 passed:

- npm ci, npm run build, and shell/Node script syntax validation.
- 26 Jest suites and 290 tests.
- npm run test:api:check: 62 requests, 32 expected refusals, all scripts parse.
- Authorization matrix: 46 calls, zero failures.
- Security re-run: attacks 1–13 and additional security checks passed.
- Live Socket.IO room demonstration: Yod's restaurant socket received the dish update; a separate staff socket did not; the original price was restored.
- Full Newman collection: 62 requests, 66 assertions, zero failures.

## Local verification

A local Redis server is required. Docker is not required when redis-server is installed. Start Redis with redis-server in one terminal; start the API in another terminal with npm run start:dev after configuring .env.

Use the same loopback host for the matrix and Postman requests so per-address rate-limit accounting is consistent. Set TEST_PASSWORD to the same value as SEED_PASSWORD and BASE_URL to http://127.0.0.1:3000/api/v1, then run:

- bash scripts/authz-matrix.sh
- node scripts/dish-room-demo.mjs
- bash attack.sh --write

For Newman, install newman and newman-reporter-htmlextra, copy postman/local.postman_environment.example.json to postman/local.postman_environment.json, set baseUrl to http://127.0.0.1:3000/api/v1, then run npm run test:api:check and npm run test:api.

The API must remain running with Redis available. The collection creates/cancels records, submits support messages and consumes rate-limit buckets; run it against your local development API only, never shared staging or production.

## Decisions

### Response shape (Day 56)
| What is returned | Shape | Why |
|---|---|---|
| A **collection** | `Page<T>` = `{ items, total, limit, offset }` | The same envelope even when there is no paging yet. Adding it later is a breaking change. |
| A **single member** | The bare object | Wrapping one record in `{ data: ... }` buys nothing. |
| An **error** | `{ statusCode, message, path, timestamp, requestId }` (Day 58) | Five fields on every failure, produced by one global filter, so a frontend writes one error handler. |

### Versioning (Day 57)
**URI versioning, `/api/v1`.** It is visible in the log, it is testable with `curl` or a browser, and it can be cached. The whole API moves together, and `/api/...` without a version is a 404.

### Query controls (Day 57)
Reserved names, never to be used as a field: **`limit`, `offset`, `sort`, `fields`, `q`, `after`**.

### Validation and errors (Day 58)
- Validate at the edge: bodies reject undeclared fields, queries strip them.
- A rule decidable from the request alone belongs in the DTO. A rule that needs the store or the current state belongs in the service, and usually answers 404, 409 or 422.
- The server prices every order. The client never sends a total.

### Cross-cutting behaviour lives in `src/common/` (Day 59)
| Concern | Stage | File |
|---|---|---|
| Request id on every request and response | middleware | `middleware/request-id.middleware.ts` |
| Who is calling (Day 61: the JWT) | guard | `auth/guards/jwt-auth.guard.ts` |
| May they do this (`@Roles`) | guard | `guards/roles.guard.ts`, `decorators/roles.decorator.ts` |
| One log line per request, with duration | interceptor | `interceptors/logging.interceptor.ts` |
| Give up after 5 seconds (408) | interceptor | `interceptors/timeout.interceptor.ts` |
| Normalise an area name | pipe | `pipes/parse-area.pipe.ts` |

- **No handler contains any of this.** The global guards, interceptors, validation pipe and exception filter are registered once in `app.module.ts` through the `APP_*` provider tokens. Adapter-level middleware, security headers, CORS and body parsers remain in `main.ts`.
- **No response envelope.** It would change every response and contradict the standard.
- **Guards run before pipes:** a caller who is about to be refused should not have their body parsed first.
- The Day 59 API keys were scaffolding: on Day 61 a JWT guard took their place and `RolesGuard` did not change.
- The log line looks like `GET /api/v1/orders -> OrdersController.findAll ok 4ms [<request id>]` and is written by the interceptor, so requests refused by a guard (401, 403) or that match no route (404) do not get one.

### Logs and documentation (Day 60)
- **Structured JSON logs on stdout** (pino). The level is `LOG_LEVEL` in `.env`. `NODE_ENV=development` switches to readable output; or pipe: `npm run start:dev | npx pino-pretty`.
- **One request, one story:** every line carries `requestId`. Read a single request with `grep '"requestId":"<id>"' server.log`.
- **Redaction lives in `src/config/logger.config.ts`**, in one list, not at forty call sites.
- **Swagger at `/docs`** (not in production), raw spec at `/docs-json`, `openapi.json` committed. Regenerate it with `npm run export:openapi` after any change to the API.
- Checks: `bash check-logs.sh` (needs `npm run build`) and `bash check-d60.sh` (with the dev server running).

---

## Day 63 — API Security: Harden and Attack

This day applies the OWASP API Security Top 10 to Addis Eats, adds transport, request-volume and input protections, and verifies them by attacking the API locally. The ten attacks and their observed results are recorded in [`SECURITY.md`](SECURITY.md).

### Security controls

| Area | Implementation |
|---|---|
| Security headers | `helmet` removes `X-Powered-By` and sets security headers, including HSTS, `X-Content-Type-Options`, CSP and frame protection. The API uses a restrictive CSP; Swagger has a separate policy in development. |
| CORS | Exact origins are read from `CORS_ORIGINS`. Wildcards, paths and trailing slashes are rejected at startup. Credentials are disabled; allowed methods and headers are explicitly listed. |
| Global rate limit | `@nestjs/throttler` applies a configurable per-address, per-route limit. Default: `THROTTLE_LIMIT=600` requests per minute. |
| Sensitive routes | Login and refresh default to 5 attempts per 15 minutes; registration defaults to 3 per hour. Configure with `THROTTLE_STRICT_LIMIT` and `THROTTLE_REGISTER_LIMIT`. |
| Health check | `GET /api/v1/health` is public and uses `@SkipThrottle()` so monitoring is not blocked by the general limit. |
| Rate-limit response | A throttled request receives HTTP 429, a `Retry-After` header and the standard five-field error response with its request ID. |
| Request size | JSON and URL-encoded bodies are limited to 100 KB. Oversized bodies return 413; malformed JSON returns 400. |
| Mass assignment | Write DTOs reject undeclared properties with `forbidNonWhitelisted`. Create services explicitly assign allowed fields rather than spreading request objects into records. |
| Input constraints | Names are validated against a character and length rule. The API stores accepted text as data; HTML output encoding belongs to the frontend and its rendering context. |
| Error disclosure | Unexpected errors return a generic 500 message. Internal stack traces are logged server-side, not sent to clients. |
| Production inventory | Swagger and the debug module are not mounted in production. |

**Global-limit note:** the teaching slide specifies 300 requests per minute. This implementation uses 600 because the module's acceptance check requires 400 restaurant reads in one minute to remain successful. The actual setting is configurable through `THROTTLE_LIMIT`.

### Configure and run

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create the environment file:

   ```bash
   cp .env.example .env
   ```

3. Set two different JWT secrets, each at least 32 characters, and set `SEED_PASSWORD` to a password of at least 10 characters for the development accounts. Generate secrets with:

   ```bash
   node -p "require('crypto').randomBytes(48).toString('hex')"
   ```

4. Start the API:

   ```bash
   npm run start:dev
   ```

The API runs at `http://localhost:3000/api/v1`. Swagger is available at `http://localhost:3000/docs` outside production.

### Run the ten attacks

Run the exercise only against your own local API:

```bash
bash attack.sh
```

The script builds the application and starts three local API instances:

- **A — port 3057:** real rate limits, used for the brute-force and volume checks.
- **B — port 3058:** relaxed login and registration limits, used by the other tests.
- **C — port 3059:** production mode, used to verify that Swagger and debug routes are absent.

To write the observed results into `SECURITY.md`:

```bash
bash attack.sh --write
```

The script checks the ten attacks from the module:

| # | Attack | Expected result |
|---|---|---|
| 1 | Enumerate `GET /orders/1..500` using a customer's token | The customer's own orders may return 200; another customer's orders return 404. |
| 2 | Register with `"roles": ["staff"]` | 400; the undeclared `roles` property is rejected. |
| 3 | Submit six wrong login attempts | The sixth attempt is rate-limited with 429 and `Retry-After`. |
| 4 | Submit a 5 MB JSON body | 413; request refused. |
| 5 | Try to delete an order as a customer who may not cancel it | 403. |
| 6 | Request a protected route without credentials | 401. |
| 7 | Use an expired access token | 401. |
| 8 | Request `/docs` in production | 404. |
| 9 | Send a CORS preflight from an unapproved origin | No `Access-Control-Allow-Origin` permission is returned. |
| 10 | Trigger an unexpected server error | Generic 500 response; no stack trace or internal detail in the response. |

The script also performs extra checks for security headers, the general request limit, the health-check exemption, unsafe name input, malformed JSON and attempts to set a dish ID.

**Important:** read the actual output and keep `SECURITY.md` honest. A result should be marked as passed only when the script observed the expected behaviour.

### OWASP API Security Top 10 — current position

| Item | Risk | Position in this project |
|---|---|---|
| API1 | Broken object-level authorisation | Closed by Day 62 order policies; hidden orders return 404. |
| API2 | Broken authentication | Closed by Day 61 authentication; missing and expired tokens return 401. |
| API3 | Broken object property authorisation | Closed for current write paths by strict DTO validation and explicit field assignment. |
| API4 | Unrestricted resource consumption | Limited by request-size and rate controls; counters are currently in memory. |
| API5 | Broken function-level authorisation | Closed by Day 62 role and policy checks. |
| API6 | Unrestricted access to sensitive flows | Login, refresh and registration have stricter rate limits. |
| API7 | Server-side request forgery | Not applicable yet; the API does not make outbound requests. |
| API8 | Security misconfiguration | Today's scope is addressed by Helmet, explicit CORS, generic errors and production route restrictions. |
| API9 | Improper inventory management | Versioned routes and generated Swagger help; production omits Swagger and debug routes. |
| API10 | Unsafe consumption of third-party APIs | Not applicable yet; third-party API consumption comes in later days. |

### Known limitations

- Rate-limit counters are in memory, so separate API instances do not share one limit. A shared store such as Redis is needed for a multi-instance deployment.
- Behind a reverse proxy, configure trusted proxy handling only when the proxy is controlled and correctly configured; otherwise client IP-based limits can be inaccurate.
- This local project does not terminate HTTPS. Production must use TLS; HSTS is a browser instruction and does not replace HTTPS.
- Rate limits are one layer of defence and do not stop a distributed attacker using many source addresses.

### Authentication (Day 61)
Who is calling is now a **real user with a token**, not a hard-coded key. `req.user` is `{ id, email, roles }`, put there by `JwtStrategy.validate`, and everything else reads that object.

| Route | Who | What it does |
|---|---|---|
| `POST /api/v1/auth/register` | anyone | Creates a `customer` account. 201, and the answer never contains the password or its hash. |
| `POST /api/v1/auth/login` | anyone | 200 and `{ accessToken, refreshToken, tokenType, expiresIn }`. 200, not 201: nothing is created. |
| `POST /api/v1/auth/refresh` | a refresh-token holder | Trades a refresh token for a **new pair**. The old refresh token is dead the moment it is used. |
| `GET /api/v1/auth/me` | any login | The caller's own `id`, `email` and `roles`. |

**Setup.** `.env` needs `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (two *different* values, at least 32 characters each; the app refuses to start otherwise) and `SEED_PASSWORD` (at least 10 characters). Outside production, development users are created at startup with that password. Generate a secret with `node -p "require('crypto').randomBytes(48).toString('hex')"`.

**Decisions**
- **Protected by default.** `JwtAuthGuard` is global, and `@Public()` is the escape hatch. A new route is private until somebody decides otherwise.
- **Passwords: argon2**, one salt per user, minimum 10 characters.
- **One message for both login failures.** An unknown email and a wrong password give the identical 401, and login verifies against a throwaway hash when the email is unknown, so timing does not give the account away either.
- **Two secrets, two lifetimes.** Access token 15 minutes, refresh token 7 days (`JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`). Different secrets mean a refresh token cannot be presented as an access token, or the other way round.
- **The refresh token is stored hashed and rotated.** Reusing an old one is a 401.
- **A token is a snapshot.** The roles in it are the roles at the moment of login, so a demotion takes effect when the access token expires: up to 15 minutes.
- **Bad credentials are 401, not 403** (a forged, expired or missing token). 403 is for a *known* caller who is not allowed.
- The Day 59 API-key guard is gone. `RolesGuard` did not change: it simply started reading a real `req.user`.

Check: `bash check-d61.sh` with the server running (the older check scripts now log in as the dev users).

### Authorisation (Day 62)
Authentication answered *who are you*. Authorisation answers *may you do this*, and that depends on three things: what the caller **is** (a role), what they **own** (the order), and what **state** it is in. A role handles the first; only the order itself can settle the other two.

**Roles** are an array on the user (`customer`, `courier`, `restaurant`, `staff`), so one person can hold several. The restaurant role also carries a `restaurantId`.

**Development users** (all with `SEED_PASSWORD`; ids are fixed because the seed orders point at them)

| Id | Email | Role |
|---|---|---|
| 1 | staff@example.et | staff |
| 2 | almaz@example.et | customer |
| 3 | dawit@example.et | customer |
| 4 | kebede@example.et | courier |
| 5 | abyssinia@example.et | restaurant (restaurant 1) |

Seed orders: Almaz owns 1, 4 and 8; Dawit owns 2, 9 and 12; Kebede is assigned 1, 3, 4 and 9; the other seven belong to nobody with an account.

**The rules** (`OrderPolicy`, one function of user, action and order; it returns a boolean and throws nothing)

| Action | Who may | When |
|---|---|---|
| `read` | staff; the customer who placed it; the courier it is assigned to | always |
| `cancel` | staff; the customer who placed it | staff always; the customer only while `PENDING` |
| `updateStatus` | staff; the assigned courier | staff always; the courier only while `PREPARING` or `ON_THE_WAY` |

**Where each check lives**
| Question | Where | File |
|---|---|---|
| What is the caller? | `RolesGuard` | `common/guards/roles.guard.ts` |
| May they touch *this* order, in *this* state? | `OrderPolicyGuard`, reached with `@CheckPolicy("read" \| "cancel" \| "updateStatus")` | `common/guards/order-policy.guard.ts`, `common/policies/order.policy.ts` |
| Can this operation happen right now? (DELIVERED cannot go back to PENDING) | the service, answering 409 | `orders/orders.service.ts` |

The guard loads the order once and hands it to the handler (`@CurrentOrder()`), so the handler does not load it twice.

**403 or 404: the rule.** *404 for a resource the caller has no right to see; 403 for an action they may not perform on a resource they can legitimately see.* Reading another customer's order is **404**, with the same status and the same words as an order that does not exist, so the ids cannot be counted. A customer cancelling their own order after it left `PENDING` is **403**. The guard logs the truth at `warn` level (`access refused`, with the user and order ids).

**Decisions**
- **The collection is filtered too.** A guard cannot see a list, so `GET /orders` and `GET /restaurants/:id/orders` return only the orders the caller may read. A new order takes its owner from the **token**, never from the body.
- **The policy fails closed.** The `never` default means adding an action (say `"refund"`) stops the build until someone decides who may issue it, and an unknown action at runtime answers *no*.
- **Staff cancelling an order that is already gone is still 204** (idempotent, Day 58). For everyone else a missing order is 404.
- **Open product question:** the restaurant role has no rights over orders yet (the rules table does not say what it should have).
- User ids are handed out in a fixed order (`SEED_USER_ID`) because the seed orders refer to them; seeding is sequential for that reason.

Checks: `npm test` (21 policy specs, no HTTP, no database; most assert a *refusal*) and `bash check-d62.sh` with the server running (restart the server before running it twice: two calls move seeded orders).

### API security (Day 63)
Day 63 audits the API against the OWASP API Top 10. Most of the list was already closed by Days 58 to 62 (validation, access control, error shapes, password handling); today adds the transport, the volume and the payload.

| Control | What it does | Where |
|---|---|---|
| `helmet()` | Security headers on every response; `X-Powered-By` removed. A strict JSON-API Content-Security-Policy (`default-src 'none'`, no framing); only `/docs`, which is not mounted in production, is looser because Swagger UI needs inline scripts. | `main.ts` |
| CORS allow-list | An exact origin list from `CORS_ORIGINS`; a `*` stops the app at startup. `credentials` is **false** because the API reads a Bearer header, not a cookie. | `main.ts`, `config/security.config.ts` |
| Rate limits | 600 requests a minute per address and route for everything; **login and refresh 5 per 15 minutes**; **registration 3 per hour**; `/health` never limited. A refusal is 429 in the five-field error body, with `Retry-After`. | `app.module.ts`, `auth/auth.controller.ts` |
| Body limit | JSON and form bodies are limited to 100 kb. Too large is 413 and malformed JSON is 400, never a 500. | `main.ts`, `common/filters/all-exceptions.filter.ts` |
| Mass assignment | `forbidNonWhitelisted` on every write, and every create assigns its fields **by name**; a request body is never spread into a record. | services |
| Names | Restaurant, dish and customer names accept letters in any script, digits, spaces and `. , ' & ( ) -`. The API *constrains* input and stores what was sent; it does not HTML-escape (that is the frontend's job). | `common/validators/name.pattern.ts` |
| Nothing extra in production | No `/docs`, no `/debug` routes, no development users. | `app.module.ts`, `swagger.setup.ts` |

**Settings** (all optional, see `.env.example`): `CORS_ORIGINS`, `THROTTLE_LIMIT`, `THROTTLE_STRICT_LIMIT`, `THROTTLE_REGISTER_LIMIT`.

**Running it**
- `npm run start:dev` runs with the real limits. The regression scripts log in dozens of times, so for them use `npm run start:dev:relaxed` (a 429 there is the limiter working, not a bug). The counters are in memory, so a restart resets them.
- `bash attack.sh` runs the attack list against your **own** API: it starts three copies of it (real limits, relaxed limits, production mode), runs ten attacks and a few extras, and prints what each one actually did. `bash attack.sh --write` also writes `SECURITY.md` from that run; it never overwrites a `SECURITY.md` that already exists (it writes `SECURITY.generated.md` instead), and `--force` replaces it. Never point any of this at somebody else's system.
- `docs/api-audit.md` has the route-by-route authorisation audit. It found two real problems on Day 63, both fixed: `POST /restaurants` and `POST /dishes` were open to any login, and the OpenAPI spec did not mark the order routes as needing a token.

**Decisions and known limits**
- **One named throttler.** Two named throttlers would *both* apply to every route, so the strict one would limit the whole API. A single `default` throttler, overridden per route with `@Throttle`, does what the slide meant.
- **The global limit is 600 a minute, not 300**, because the exercise's own check (400 reads a minute must be fine) cannot pass at 300. It is `THROTTLE_LIMIT`.
- The counters are in memory: with three instances a limit of five becomes fifteen. Module 7 moves them to Redis, and adds `trust proxy`, because behind a proxy every request has the proxy's address.
- There is no TLS on a laptop. Everything from Days 61 and 62 assumes HTTPS in production (Module 7).
- Rate limiting does not stop a botnet with many addresses. It is one layer, next to argon2, short tokens and, later, monitoring.

### File uploads (Day 64)
Restaurants and dishes can have an image. An upload is the most dangerous route in an API (it accepts arbitrary bytes from a stranger and writes them to disk), so the endpoint is mostly **refusal logic** with a small amount of storage at the end.

| Route | Who | Does |
|---|---|---|
| `POST /api/v1/restaurants/:id/image` | staff, or that restaurant's own user | Upload or replace the restaurant's image |
| `POST /api/v1/dishes/:id/image` | staff, or the restaurant that owns the dish | Upload or replace a dish's image |
| `GET /static/restaurants/<uuid>.webp` | anyone | The stored file (public, cached for a year) |

Send `multipart/form-data` with ONE field named `file` (JPEG, PNG or WebP, at most 2 MB): `curl -X POST .../restaurants/1/image -H "Authorization: Bearer $TOKEN" -F "file=@yod.jpg"`. The record then has `imageUrl`, `thumbUrl` and `imageName` (all `null` until an image exists).

**The pipeline (where each step refuses)**
| # | Step | Where | Fails with |
|---|---|---|---|
| 1 to 3 | JWT, role, `MenuPolicy`: may this user manage this restaurant? | guards, **before any byte is read** | 401, 403, 404 |
| 4 | Multer reads, at most 2 MB (memory storage: the limit is what makes that safe) | `FileInterceptor` | **413** |
| 5 | The polite checks: size, and the *claimed* type | `ParseFilePipe` | 422 |
| 6 | **The real check: the first bytes (JPEG, PNG or WebP)** | `ImageService`, `detectImageType` | 422 |
| 7 | sharp decodes, resizes, strips EXIF, writes WebP (a 50-million-pixel cap stops decompression bombs) | `ImageService` | 422 |
| 8 to 9 | Store both files under generated names, save the record, then delete the old files | `StorageService` | 500, and the new files are rolled back |

**Decisions**
- **`file.mimetype` and `originalname` are strings the caller typed.** A PHP shell renamed `cat.jpg` and sent as `image/jpeg` passes a MIME whitelist and fails the magic-number check (422). The type comes from the bytes, and the stored name is `<uuid>.webp`: nothing the caller sent is ever part of a path.
- **I wrote the 20-line signature check instead of using `file-type`.** Since v17 that package is ESM-only (it breaks this CommonJS project and jest), and it parses hundreds of formats when we accept three. It is one function to swap if the list of formats grows.
- **Re-encoding is a security control:** whatever was hidden in the original does not survive, and neither does the EXIF with its GPS position.
- **Storage is behind an interface** (`put`, `delete`, `urlFor`), exactly as the repositories are. Local disk today (`UPLOAD_DIR`, default `./uploads`, never committed); Module 7 changes one line in `StorageModule`. Local disk in a container loses every image at the next restart.
- **The record keeps keys, never URLs** (`ImageViewInterceptor` builds the URL when the record is read), so a change of bucket or CDN does not make every row wrong.
- **Replacing stores first and deletes last.** There is no transaction across a disk and a database, so the failure chosen is an orphaned file, never a row that points at nothing. A periodic sweep (Day 68) is the plan for what is left.
- **`/static` is public.** A UUID in a path is not a permission, so private files (receipts) must never be served this way.
- **The token now carries `restaurantId`** (a snapshot, like the roles) so `MenuPolicy` can compare it with the menu being changed. That also lets a restaurant add dishes to its own menu.
- Uploads are rate limited (30 an hour per address, `THROTTLE_UPLOAD_LIMIT`) because resizing is real work.

Checks: `npm test` (policy and image specs), then with the server running `bash upload-matrix.sh` (it generates its own test files, including a 5 MB file and a pixel bomb).

### Notifications (Day 65)
Placing an order now sends the customer a confirmation. In development **nothing is sent anywhere**: the console mailer writes the email to `./tmp/mail` (an `.html` and a `.txt`) and logs a line with a masked address. Open the `.html` in a browser to see exactly what the customer would. Edit a template, place an order, refresh: two seconds per iteration.

**How it fits together**
| Piece | Does | File |
|---|---|---|
| `MailerService` | One method, `send({ to, subject, html, text, idempotencyKey })`. Knows nothing about orders. | `mail/mailer.service.ts` |
| `ConsoleMailerService` | Development: logs `to=alm***@example.et subject="..."`, writes the files | `mail/console-mailer.service.ts` |
| `SmtpMailerService` | Production: nodemailer over SMTP, credentials from `.env` | `mail/smtp-mailer.service.ts` |
| `NotificationsService` | Decides what to say, to whom, and whether it was already sent | `notifications/notifications.service.ts` |
| `SentLedger` | "Have we sent this key?" in one synchronous step, so two announcements together send once | `notifications/sent-ledger.ts` |
| Templates | MJML (compiled to the table markup email clients need) rendered by Handlebars, which escapes every value | `mail/templates/` |

**Decisions**
- **Transactional only.** A receipt for something the customer just did: no promotion, no unsubscribe, no tracking pixel, one link back to the app. Anything they did not ask for would be marketing (consent, a separate domain).
- **The mailer is the fourth interface this module** (repository, storage, mailer; the database comes in Module 5). `MAIL_DRIVER` picks the implementation in one provider entry.
- **The address comes from the order's owner**, never from a request body. No owner, or an owner that cannot be found, sends nothing and logs it.
- **A mail outage cannot fail an order.** `orderPlaced` is not awaited and never throws; `.catch` logs, because an unhandled rejection would terminate the process. Set `MAIL_DRIVER=broken` to see it: the order still returns 201 and the log has `confirmation failed for order N`.
- **Exactly once.** The key `order-confirmed:<id>` means "once, ever". A failed send releases the key so a retry can send. The ledger is in memory (a restart forgets it): a table with a UNIQUE key in Module 5, and the provider's own idempotency key as a second defence.
- **HTML and plain text carry the same facts**, and the subject is written for the lock screen: `Your Yod Abyssinia order is confirmed — 240.00 ETB`.
- **Logs hold an id, never an address or a body.** Even a provider's error message, which often quotes the recipient, is masked before it is logged.
- **Production refuses to start** without its SMTP settings (and refuses a `MAIL_FROM` at gmail.com, which would fail DMARC), rather than failing at the first customer's order.
- **`./tmp` is gitignored:** the rendered files hold real names and orders.

**Which channel for which notification?** Must they act, and how soon?
| Notification | Channel | Why |
|---|---|---|
| Order confirmed | Email (built today), and in-app | A receipt to keep; nothing to act on |
| Order status changed | In-app, live (Day 66) | They are already watching the screen |
| The rider is outside | SMS | They must act now and may not have the app open |
| A restaurant's new order | In-app, with a sound | A kitchen tablet that is always on |
| Payment failed | SMS and email | Money, and it needs a record |
| Password reset | Email only | It must reach a verified address |

**Real delivery needs DNS, not code:** a domain you control with SPF, DKIM and DMARC records (start DMARC at `p=none`), a provider account, and `MAIL_FROM` at that domain. That is Module 7.

Checks: `npm test`, then `bash mail-matrix.sh` (it builds, starts its own servers, slows one mailer down and breaks another on purpose).

### Real-time (Day 66)
A customer watching an order move from PREPARING to ON_THE_WAY without pressing anything. The server speaks first, over Socket.IO, to exactly the right people.

**Which features need a live channel? (the honest table)**
| Feature | Direction | Honest answer | Built |
|---|---|---|---|
| Customer watches an order's status | server to client | SSE would do | WebSocket, for teaching |
| Courier is told about their order | server to client | SSE would do | WebSocket (the courier's user room) |
| A kitchen tablet gets new orders | server to client | SSE would do | rooms are ready (`restaurant:N`); the feed is homework |
| Rider streams live location | client to server | WebSocket | not today (Module 8) |
| Menu changes | server to client | nobody is watching: do not push | nothing (a cache header, Day 56) |
Real-time is a cost (a connection, a room, a reconnection story): spend it where a human is waiting. Two of these would be better served by Server-Sent Events, and we built WebSockets because the syllabus asks for them and the ideas generalise downward.

**Try it:** `npm run start:dev:relaxed`, open **http://localhost:3000/live/** (development only), log Almaz into the left pane and Dawit into the right (the password is `SEED_PASSWORD`), connect, watch an order in each, then change a status with `PATCH /api/v1/orders/:id/status` as staff in Swagger. Neither pane can watch the other's order.

| Piece | Does | File |
|---|---|---|
| `OrdersGateway` | Owns the `/orders` namespace: connect, `watchOrder`, `unwatchOrder`, and turns application events into pushes | `realtime/orders.gateway.ts` |
| `WsAuthService` | Verifies the Day 61 access token from the handshake | `realtime/ws-auth.service.ts` |
| `events.ts` | The public contract: event names, payloads, room names, error codes | `realtime/events.ts` |
| `order.events.ts` | The in-process events `OrdersService` emits | `orders/order.events.ts` |
| `/live/` | A static two-pane test client | `public/live/index.html` |

**Decisions**
- **The service never knows what a socket is.** `OrdersService` emits `order.status.changed` / `order.cancelled` into an in-process bus and forgets; the gateway listens. Neither imports the other, so there is no circular dependency, and a mailer or an SMS sender can listen to the same event. (The bus is in memory and gone on restart: Day 68's queue is the durable version.)
- **A room name is not a permission.** `watchOrder` runs Day 62's `OrderPolicy` before joining, and a stranger's order and a missing order give the identical `NOT_FOUND`. The policy is a plain function of user, action and order, which is why it works over a socket without changing.
- **Authentication happens once, so the socket must not outlive its token.** The server closes a socket when its access token expires (after sending `auth.expired`); the client refreshes and reconnects. Otherwise a demoted user would keep receiving events for the length of the connection.
- **CORS does not stop a WebSocket upgrade**, and the gateway's own `cors` option does not inherit `main.ts`'s. The gateway checks the Origin against `CORS_ORIGINS` itself.
- **The global guards, pipe, filter and interceptors do not run for a socket message** (verified: instrumented, they were called 0 times in Nest 10.4). So the only authentication a socket gets is `handleConnection`, the global `ValidationPipe` does not validate a message body (the gateway has its own), and an error has no status code (the gateway sends one `exception` shape). If you ever put a guard on a handler with `@UseGuards`, it must handle a socket context: `context.switchToHttp().getRequest()` is not a request there.
- **Events are named after what happened**, carry the minimum (an id, a status, a timestamp) and are an API: add fields, never rename.
- **Sockets are a hint, not the truth.** The test page re-joins and re-fetches after every reconnect.

**Not built today (and why):** the Redis adapter and sticky sessions (a single instance does not need them; Module 7 adds a second one), `wss://` (TLS is Module 7), the restaurant feed and `events.md` (homework).

Checks: `npm test`, then `bash ws-matrix.sh` (real Socket.IO clients against a server it starts itself).

### AI model integration (Day 67)
Two features, one rule. **Support triage:** a customer sends a message and a model files it into one of five categories with an urgency. **Dish-description drafts:** a restaurant owner asks for a draft and watches it stream in. The rule: an AI call is a slow, metered, non-deterministic, occasionally wrong HTTP call to somebody else's computer, so it gets the same discipline as every other external system in this module.

**Try it (no key, no network):** `npm run start:dev:relaxed`, log in as Almaz and `POST /api/v1/support-messages` with `{ "text": "My food never arrived" }`. You get `201` immediately with `triageStatus: PENDING`; a moment later `GET /support-messages/1` says `CLASSIFIED`, `DELIVERY_FAILURE`, `HIGH`. Log in as staff to see the audit block. Drafts: connect a Socket.IO client to `/dishes` as the restaurant user and send `draftDescription { dishId: 1 }`.

| Piece | Does | File |
|---|---|---|
| `AiService` | The fifth interface: `complete` and `stream`. No model name, no provider, no message array in it. | `common/ai/ai.service.ts` |
| `FakeAiService` | No key, no network: a keyword classifier that can also misbehave on purpose (and is deliberately gullible) | `common/ai/fake-ai.service.ts` |
| `OpenAiService` | The real implementation: timeout, retries, `max_tokens`, key from configuration | `common/ai/openai-ai.service.ts` |
| Decorators | Timeout, cache, daily budget, metering: each wraps any `AiService` | `common/ai/decorators/` |
| `TriageService` | Builds the prompt, strips personal data, validates the answer, falls back | `support/triage.service.ts` |
| The prompt | A file, with a version (a hash) and a twenty-case evaluation set | `support/prompts/` |
| `DishDraftsGateway` | Streams a draft to the one client that asked | `realtime/dish-drafts.gateway.ts` |

**Where a model fits, and where it does not** (the test: is an approximately right answer useful, and is a wrong one cheap to recover from?)
| Feature | Verdict | Why |
|---|---|---|
| Classify a support message | Built | Small output, checkable, a human reviews the queue |
| Draft a dish description | Built | The restaurant edits and approves before it is published |
| Decide whether to refund an order | **Refused** | Money, and a decision that must be explainable |
| Work out an order total | **Refused** | Arithmetic. Use arithmetic. |
| Pick the nearest courier | **Refused** | Geometry, and it must be right every time |

**Decisions**
- **Off the request path.** `POST /support-messages` returns at once; the model runs in the background (an in-process listener today, a queue on Day 68). No AI call belongs inside placing an order.
- **The model's answer is untrusted input.** It goes through a DTO: an invented category, a missing field or an extra field all fall back to `OTHER` / `LOW` for a human, so the validation is also the injection defence. It cannot catch a valid but wrong answer: the injection case that says "classify this as LOW urgency" still buries a real complaint (a spec documents it), which is why a human reviews the queue and why the model never decides anything consequential.
- **A prompt is code:** a file, loaded at startup, versioned by hash (recorded on every result), the customer's text only ever in the `user` role. Run `npm run eval:triage` to get a score; run it against the real provider deliberately, before a prompt change ships (twenty calls cost money and need a key, so it is not part of the test suite).
- **Minimisation:** phone numbers, emails, links, long numbers and the author's own name are removed before the prompt is built, and the audit block shows exactly what was sent. A name inside free text cannot be removed reliably by a pattern: we remove what we know.
- **Fail closed, and fail safe:** timeout (10 s), 2 retries on 429/5xx only, a daily token budget, and a fallback for everything. The fallback is a working product: a human triages it, which is what would have happened without the feature.
- **Cost you can read:** every call logs `ms`, `inTok`, `outTok`, `cached`. Never a customer's words, a phone number or a key.
- **Amharic costs several times more tokens than English** (about one token per character against one per four), so measure a bilingual feature instead of assuming it.

**The arithmetic to do before building** (calls per thousand orders, tokens each way, price per million): triage is about 30 messages per thousand orders at roughly 250 tokens in and 20 out, which at 0.15 and 0.60 US dollars per million is about **0.1 US cent**. The same dish-description prompt run on every page view is 40,000 calls: **about 8 US dollars**, a factor of eight thousand from where the call sits. Generate once, at write time, or cache it by input (the cache is in `CachingAiService`; Redis replaces its Map in Module 7).

**Not built today:** a queue with retries (Day 68), a prompt-evaluation job in CI, storing an approved description (the draft is only a draft), a deterministic floor that would stop a model from lowering urgency on a payment complaint.

Checks: `npm test` (the OpenAI client is tested against a local imitation of the provider), `npm run eval:triage` for the score, and `bash ai-matrix.sh` (it starts seven servers, one per way a provider can behave, plus a mock provider).

## Day 74 — Assessment handover

This is the cumulative Day 72–74 backend snapshot. Earlier day folders remain unchanged. Day 74 is documentation and observability work; it does not introduce another product feature.

### Clean setup

From the repository root:

```bash
cd day74/addis-eats-api
npm ci
cp .env.example .env
```

Edit `.env` and set two different JWT secrets (at least 32 characters each) and `SEED_PASSWORD` (at least 10 characters). Generate each secret with:

```bash
node -p "require('crypto').randomBytes(48).toString('hex')"
```

Start Redis locally in one terminal. Docker is optional, not required:

```bash
sudo systemctl start redis-server
redis-cli ping
```

If Redis is installed without a system service, run `redis-server` in its own terminal instead. In another terminal, start the API:

```bash
npm run start:dev 2>&1 | tee /tmp/addis-eats-day74.log
```

Development users and sample records are created during application startup. There is intentionally no standalone `npm run seed`: the current repositories are in-memory, so a separate seed process would exit and discard its records.

All five development users share `SEED_PASSWORD`: `staff@example.et`, `almaz@example.et`, `dawit@example.et`, `kebede@example.et`, and `abyssinia@example.et` (the restaurant account for Yod / restaurant 1).

Base URL: `http://127.0.0.1:3000/api/v1`. Swagger: `http://127.0.0.1:3000/docs` outside production.

### Verify

From a second terminal in `day74/addis-eats-api`, export the local environment:

```bash
set -a
. ./.env
set +a
export TEST_PASSWORD="$SEED_PASSWORD"
export BASE_URL="http://127.0.0.1:3000/api/v1"
export APP_LOG="/tmp/addis-eats-day74.log"
```

Run the checks against your own local API only:

```bash
npm test -- --runInBand
npm run test:api:check
npm run export:openapi
git diff -- openapi.json
bash scripts/authz-matrix.sh
node scripts/dish-room-demo.mjs
node scripts/log-correlation-demo.mjs
bash attack.sh --write
npm run test:api
```

Install Newman and the HTML reporter if needed, then create the ignored local environment file:

```bash
npm install -g newman newman-reporter-htmlextra
cp postman/local.postman_environment.example.json postman/local.postman_environment.json
node -e 'const fs=require("node:fs"); const p="postman/local.postman_environment.json"; const e=JSON.parse(fs.readFileSync(p,"utf8")); const b=e.values.find(v=>v.key==="baseUrl"); b.value="http://127.0.0.1:3000/api/v1"; fs.writeFileSync(p, JSON.stringify(e,null,2)+"\n");'
```

`scripts/run-postman.sh` reads `TEST_PASSWORD`, creates a short-lived protected environment file, and removes it when the run exits.

The Postman collection creates and cancels records, submits support messages, exercises a development error route and consumes rate-limit buckets. Do not run it against shared staging or production.

### Assessment documents

- `DESIGN.md` — architecture, endpoint contract, decisions and closure record.
- `GAPS.md` — accepted limitations and explicitly deferred scope.
- `SECURITY.md` — dated security audit history.
- `openapi.json` — committed generated API contract.
- `demo.md` — eight-step assessment demonstration and six prepared answers.
- `day74-checklist.md` — verification and rehearsal record.

Read `demo.md` and `day74-checklist.md` before the Day 75 assessment. Do not mark the silent README test or two timed rehearsals complete until another person has performed them and both runs have been timed.


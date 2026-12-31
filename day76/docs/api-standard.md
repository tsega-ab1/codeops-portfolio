# Addis Eats API standard

One page. The API follows it. When the two disagree, one of them is wrong and gets fixed.
**Version 1** - base URL `/api/v1`

## 1. Naming
- Plural nouns, lower case, hyphenated: `/restaurants`, `/order-items`. No verbs, no file extensions, no trailing slash.
- The id identifies and nothing else: `/orders/4821`.
- Nest only to show belonging, and never deeper than two levels: `/restaurants/1/dishes`, `/restaurants/1/orders`, `/restaurants/1/dishes/7`.
- A filter is never a path, it goes in the query string: `/orders?status=PENDING`, `/restaurants?isOpen=true`.
- One named sub-action is allowed on a member when a single field changes on its own under its own rules: `PATCH /orders/:id/status`.

## 2. Versioning
- **URI versioning.** Every route lives under `/api/v1`. The whole surface moves together, never one endpoint at a time.
- `/api/...` without a version is a **404**. A version is never sent as a query parameter.
- A new version is needed only for a breaking change: renaming or removing a response field, making an optional request field required, narrowing what a field accepts, or changing a status code for the same outcome. Adding an endpoint or an optional field is not breaking.
- Retiring a version (policy, not built yet): `Deprecation` and `Sunset` headers, months of overlap with both versions supported, then `410 Gone` with a link to the migration guide.

## 3. Methods
| Method | Used for | Safe | Idempotent | Success |
|---|---|---|---|---|
| GET | Read | yes | yes | 200 |
| POST | Create | no | no | 201 + `Location` |
| PATCH | Change part of a member (omitted fields are untouched) | no | not necessarily | 200 |
| DELETE | Remove | no | **yes** | 204 |

- PUT is not used: clients never hold the whole representation of a record.
- A GET never changes anything.
- **POST** answers `201` with `Location: /api/v1/<collection>/<new id>`. A failed POST has no `Location`.
- **DELETE is idempotent:** `204` with an empty body every time, including a repeat call and an id that never existed. A malformed id is still a `400`.
- **Who may call what** (section 7): all order routes require a Bearer token. Customers place orders and read their own; couriers read assigned orders and may update their status; staff can see all orders, update status and cancel any order; a customer may cancel their own `PENDING` order.
- **Creating an order** (`POST /orders`): the client sends the lines (`dishId` and `quantity`), never a total. The server prices the order from the dishes. The checks run in a fixed order: the restaurant exists, then the restaurant is open, then every dish is on that restaurant's menu, then the order is priced and saved.
- **Order status** may only move along these arrows. Anything else is a `409`.

| From | May become |
|---|---|
| PENDING | PREPARING, CANCELLED |
| PREPARING | ON_THE_WAY, CANCELLED |
| ON_THE_WAY | DELIVERED |
| DELIVERED | nothing (terminal) |
| CANCELLED | nothing (terminal) |

## 4. Responses
- **Collections:** `{ items, total, limit, offset }`, even when empty. `total` counts the rows that matched, before paging.
- **Members:** the object itself, with no wrapper. **There is no envelope** (`{ data: ... }`): it would change every response and contradict this document.
- **Errors:** always **five fields**, whatever went wrong:

```json
{ "statusCode": 404, "message": "Order 99999 was not found",
  "path": "/api/v1/orders/99999", "timestamp": "2026-11-19T09:30:00.000Z",
  "requestId": "3f0c8c1e-6a52-4c2b-9d0e-2f6a5b7c1d11" }
```
  - `message` is a string, or an array of strings for validation (one per broken rule, naming the field, for example `lines.0.dishId must be a positive number`).
  - `requestId` is the id of the request, always set (see below), never `null`.
  - A stack trace never appears in any response. An unexpected failure is a `500` with the message `Internal server error`, and the detail goes to the server log only.
- **Every response carries an `x-request-id` header.** If the caller sends one and it is safe (letters, digits, `.`, `_`, `-`, at most 128 characters) it is kept, otherwise a uuid is generated. Quote it when reporting a problem: it is the same id as the error's `requestId` and the one on the server's log line.
- **Money** is a whole number of santim (24000 = 240.00 ETB), never a decimal.

## 5. Validation and query controls
**At the edge:** a request body must contain only declared fields (an undeclared one is a `400` that names it). Query strings are more forgiving: an undeclared parameter is ignored. Every broken rule is reported at once, not only the first.

**Formats:** a TeleBirr number is `09xxxxxxxx` or `+2519xxxxxxxx`. A santim amount is a whole number from 1 to 10,000,000 (100,000 ETB). When `paymentMethod` is `TELEBIRR`, `phone` is required. An area is one of `Bole`, `Kazanchis`, `Piassa`, `Megenagna`; `GET /delivery-fees?area=` accepts any letter case (`bole`, `BOLE`) and answers with the canonical `Bole`.

**Reserved names:** `limit`, `offset`, `sort`, `fields`, `q`, `after`. No resource may have a field with one of these names, so a filter can never collide with a control. (`after` is reserved for cursor paging and is not built yet.)

| Control | Form | Rule |
|---|---|---|
| `limit` | `?limit=10` | integer 1 to 50, default 20 |
| `offset` | `?offset=20` | integer 0 or more, default 0 |
| `sort` | `?sort=name`, `?sort=-totalSantim`, `?sort=area,-totalSantim` | a leading `-` means descending; several keys run left to right |
| `fields` | `?fields=id,status,totalSantim` | comma separated; the response keeps only these keys |
| `q` | `?q=abyssinia` | case-insensitive "contains" on `name` |
| equality | `?area=Bole` | the field name is the parameter name |
| several values | `?status=PENDING,PREPARING` | one key, comma separated (a repeated key also works) |

| Collection | Filters | Sort fields (default first) | `q` | `fields` |
|---|---|---|---|---|
| `/orders` and `/restaurants/:id/orders` | `status`, `area` | `id`, `customer`, `area`, `totalSantim` | no | yes |
| `/restaurants` | `area`, `isOpen` | `name`, `area` | yes | no |
| `/dishes` | `restaurantId` | `name`, `priceSantim` | yes | no |
| `/restaurants/:id/dishes` | none | `name`, `priceSantim` | yes | no |

- Order of work: filter, search, sort, page, then pick fields.
- A value that is not allowed (an unknown status, a sort field that does not exist, a field name that is not on the record) is a `400` that names the parameter.

## 6. Status codes
| Code | Used when | Example |
|---|---|---|
| 200 | A read or a PATCH worked | `GET /orders` |
| 201 | A POST created something (with `Location`) | `POST /orders` |
| 204 | A DELETE worked (always, empty body) | `DELETE /orders/6` |
| 400 | The request itself is wrong: a malformed id, a failed format rule, a cross-field rule, an undeclared field, a value that is not allowed | phone `0812345678` |
| 401 | The route needs an identity and the caller gave none | `DELETE /orders/6` with no `Authorization` header, or an expired token |
| 403 | The caller is known and the answer is no: the right token for the wrong role | a customer token on a staff route |
| 404 | The thing asked for is absent: an unknown id, an unknown parent, a `restaurantId` in a create body that matches nothing (existence outranks everything), or a path without `/v1` | `restaurantId: 99` |
| 408 | The request took longer than 5 seconds and the server stopped waiting | `GET /debug/slow?ms=6000` |
| 409 | The request is fine but the current state refuses it | a closed restaurant, `DELIVERED` to `PENDING` |
| 422 | The request is valid but contradicts a relationship | a dish from another restaurant's menu |
| 500 | Our bug. Never on purpose | an unexpected error |

**How a domain error becomes a status** (the same table is in `src/common/filters/all-exceptions.filter.ts`):

| Domain error | Status |
|---|---|
| OrderNotFoundError, RestaurantNotFoundError, DishNotFoundError | 404 |
| InvalidTransitionError, RestaurantClosedError | 409 |
| DishNotOnMenuError | 422 |
| PaymentDeclinedError (defined, reachable from Day 61) | 402 |
| anything else | 500, generic message |

- **400, 404, 409, 422 in one line each:** 400 = fix the request. 404 = it is not there. 409 = the request was fine, the state said no. 422 = the request was fine, but it contradicts another record.
- **401 or 403:** 401 = I do not know who you are, authenticate and try again. 403 = I know who you are and the answer is still no, do not retry.
- **408 stops the waiting, not the work.** The handler may still finish, so a timed-out write may still have happened. Retrying a write is not safe by itself.
- Not used yet: 429 (Day 63).

## 7. Callers and roles (temporary until week 12)
- A caller identifies itself with `Authorization: Bearer <access token>`, obtained from `POST /auth/login`. The two JWT secrets live in configuration (`.env`), never in code. Every route needs a token except those marked `@Public()` (browsing restaurants, dishes and delivery fees, and the `/auth` routes that come before you have a token). Every failure to identify the caller is a 401; a known caller without the role is a 403.
- A missing key is fine on an open route and a `401` on a route that needs a role. A wrong key is a `403` **everywhere**, open routes included.
- A route declares role-level access with `@Roles(...)`. Every order route requires an access token. Customers may place orders, read their own, and cancel only their own `PENDING` orders. Couriers may read orders assigned to them and update the status of assigned orders in allowed states. Staff may read, update and cancel any order. A stranger's attempt to read or act on another customer's order is hidden with 404.
- In week 12 a JWT guard replaces the key lookup and puts a real user on the request. The roles check does not change.
- `/api/v1/debug/*` exists in development only (it is not mounted when `NODE_ENV=production`) and is not part of the contract.

## 8. Logs and documentation
- **Logs are structured JSON, one object per line, written to stdout.** The application never opens a log file: whatever runs it collects stdout. The level comes from the `LOG_LEVEL` environment variable (`error`, `warn`, `info`, `debug`, `verbose`); production runs at `info`.
- **Every line a request writes carries its `requestId`** (and the `handler` that answered), including lines written by services, which are never passed the id.
- **The level says who acts:** `error` is our bug (a 5xx), `warn` is the caller's mistake and worth a look this week (a 4xx), `info` is a fact worth keeping, `debug` is detail for diagnosing and is off in production.
- **Never logged:** passwords, tokens, API keys, whole phone numbers, whole request bodies. The logger censors `authorization`, `cookie`, `password`, `phone` and `telebirrPhone` wherever they appear, so no call site has to remember.
- **The API documents itself.** A browsable, callable page is served at `/docs` and the raw OpenAPI document at `/docs-json`, in every environment except production. Every endpoint has a summary, and every failure code it can return is documented.
- **`openapi.json` is committed** and regenerated with `npm run export:openapi`. A pull request that changes the API also changes this file, so a breaking change shows up in the diff.

## 9. Authorisation (Day 62)

- **Four roles**, kept on the user as an array: `customer`, `courier`, `restaurant`, `staff`. A user may hold several. The restaurant role also carries a `restaurantId`.
- **The role is a snapshot.** It is copied into the access token at login, so a demotion takes effect when the access token expires: **up to 15 minutes**. That window is accepted and is not zero.
- **Three questions, three places.** What the caller *is* is a role check (`@Roles`, `RolesGuard`). Whether the order is *theirs*, and what *state* it is in, need the order itself: that is `OrderPolicy`, reached through `@CheckPolicy(action)` and `OrderPolicyGuard`, which loads the order once and hands it to the handler (`@CurrentOrder()`).
- **403 or 404: the rule.** *404 for a resource the caller has no right to see; 403 for an action they may not perform on a resource they can legitimately see.* Reading another customer's order is **404**, with the same status and the same message as an order that does not exist, so the ids cannot be counted. A customer cancelling their own order after it left PENDING, or a courier cancelling an assigned order, is **403**. The guard logs the real reason at `warn` level.
- **Collections filter too.** `GET /orders` and `GET /restaurants/:id/orders` return only the orders the caller may read. A guard cannot see a list, so the service filters.
- **Business rules stay in the service.** "Can a DELIVERED order move?" is a 409 from `OrdersService`, not a policy. The policy is the one place that answers "may this caller?", and it returns a boolean, never a status code.
- **Staff cancelling** an order that is already gone is still 204 (idempotent, Day 58). For everyone else a missing order is 404.

## 10. Security configuration (Day 63)

- **Headers:** `helmet()` on every response, with a strict JSON-API Content-Security-Policy (`default-src 'none'`, no framing). `X-Powered-By` is removed. Only `/docs` (never mounted in production) has a looser policy, because Swagger UI needs inline scripts.
- **CORS:** an exact origin list from `CORS_ORIGINS`, never `*`; a wildcard stops the app at startup. `credentials` is **false** because the API authenticates with an `Authorization` header, not a cookie. CORS is a browser control, not access control: guards and policies run for every caller.
- **Rate limits** (per address, in memory until Module 7 adds Redis): 600 requests a minute per route for everything, **5 per 15 minutes on login and refresh, 3 per hour on registration**, and `/health` is never limited. A refusal is **429**, in the five-field error shape, with `Retry-After` (seconds).
- **Body size:** JSON and form bodies are limited to 100 kb. Too large is **413**; malformed JSON is **400**. Neither is ever a 500.
- **Mass assignment:** `forbidNonWhitelisted` on every write, and every create assigns its fields by name. A request body is never spread into a record.
- **Names:** restaurant, dish and customer names accept letters (any script), digits, spaces and `. , ' & ( ) -`. The API constrains input and stores what was sent; it does not HTML-escape. Encoding for HTML is the frontend's job.
- **Nothing extra in production:** no `/docs`, no `/debug` routes, no development users.

## 11. File uploads (Day 64)

- **Routes:** `POST /restaurants/:id/image` and `POST /dishes/:id/image`: `multipart/form-data` with ONE field named `file`. 201 returns the record with `imageUrl`, `thumbUrl` and `imageName`. A record with no image answers `null` for all three, never a missing property.
- **Who:** staff, or a user with the restaurant role for **their own** restaurant (the `restaurantId` in the token). A refusal is **403**: a menu is public, so nothing is hidden. The same `MenuPolicy` lets a restaurant add dishes to its own menu.
- **The pipeline, in order, and where each step refuses:** the JWT (401), the role (403), the policy (403/404), Multer's 2 MB limit (**413**), `ParseFilePipe` on size and the *claimed* type (**422**), the magic-number check on the bytes (**422**), sharp decoding (**422** if corrupt or over 50 million pixels), storage and the save (500, and the stored files are rolled back). Steps 1 to 3 refuse before a single byte of the body is read.
- **No file, or the wrong field name, is 400** (a malformed request). A file that is the wrong KIND is **422** (a well-formed request whose content is not acceptable).
- **The caller's claims are never trusted:** `originalname`, `mimetype` and the extension are strings the caller typed. The type is read from the bytes. The stored name is a generated UUID plus the extension of the *detected* type; the original name is kept only as a cleaned label and is never part of a path.
- **Re-encoded, always:** every image is decoded and written again as WebP (at most 1200 x 800, plus a 320 x 240 thumbnail), which removes whatever the original carried, EXIF and its GPS position included.
- **Storage is behind `StorageService`** (`put`, `delete`, `urlFor`). Today it is local disk (`UPLOAD_DIR`); Module 7 changes one line in `StorageModule`. The record keeps **keys, never URLs**: the URL is built when the record is read.
- **Replacing** stores the new files, saves the record, and only then deletes the old files; if the save fails the new files are deleted. There is no transaction across a disk and a database, so the failure we choose is an orphaned file (a sweep collects it later), never a row pointing at nothing.
- **Public files:** `/static/...` has no authorisation and is cached for a year (names never change). Anything private, such as a receipt, goes through a controller or a signed URL, never a long random path.

## 12. Notifications (Day 65)

- **Transactional only.** Addis Eats sends a receipt for something the customer just did. Anything the customer did not ask for is marketing, needs explicit consent and an unsubscribe, and is sent from a separate domain. The confirmation contains no promotion, no tracking pixel and exactly one link (back to the app).
- **One place decides.** `NotificationsService` composes the message and calls `MailerService.send` (one method). Controllers never mention mail. The mailer is chosen by one provider entry in `NotificationsModule` (`MAIL_DRIVER`: `console` in development, `smtp` in production).
- **The recipient is the order's owner**, resolved from the order (`customerId`), never an address from a request body. An order with no resolvable owner sends nothing and is logged.
- **Never in the request path.** `OrdersService` calls `orderPlaced` without awaiting it, and it never throws: a mail outage is a log line, never a failed order. (Today a failed send means a missing confirmation; Day 68's queue retries it until it works.)
- **Exactly once.** Every notification has an idempotency key that encodes its rule (`order-confirmed:4821`: once, ever). A second announcement sends nothing; a failed send releases the key so a retry can send.
- **Logs:** an id, never an address and never a body. Where an address is useful for debugging it is masked (`alm***@example.et`), including inside a provider's error message.
- **Content:** every email has an HTML and a plain-text version carrying the same facts, and a subject written for the lock screen (restaurant and total). Names are escaped in HTML. Email never carries a password, a full card number, a long-lived code or a session token.
- **Channels:** must they act, and how soon? Act within minutes: SMS or push. Something to keep: email. Something they are already looking at: in-app (Day 66). See the README for the table.

## 13. Real-time (Day 66)

- **One namespace:** `/orders` (Socket.IO). Connect with `io(url + "/orders", { auth: { token: accessToken } })`: the token goes in the handshake **auth payload**, never the query string (query strings end up in logs and history). Always `wss://` in production.
- **Authentication happens once, at connect.** The Day 61 access token is verified with the same secret and a pinned algorithm; anything wrong (missing, forged, expired, a refresh token) and the server closes the socket at once. **A socket never outlives its token:** when the token expires the server emits `auth.expired` and closes it, and the client refreshes the token and reconnects.
- **Origins:** CORS does not stop a WebSocket upgrade, so the gateway checks the Origin header against `CORS_ORIGINS` itself (the API's own origin is allowed for the development test page). A client that sends no Origin is not a browser and is allowed: authentication is a token, not a cookie.
- **Rooms** are labels, not permissions, named `type:id`: `user:7` (every device a person has open, joined on connect), `restaurant:1` (a restaurant user's devices, joined on connect), `order:4821` (whoever is watching it now, joined only by `watchOrder`, **after** `OrderPolicy.can(user, "read", order)`). Nothing is ever broadcast to everyone.
- **Client to server:** `watchOrder { orderId }` and `unwatchOrder { orderId }`, answered with an acknowledgement (`{ status: "watching" | "unwatched", orderId }`). A socket may watch at most 20 orders. Messages are validated by the gateway's own pipe (the global one does not reach a gateway); a message of more than 16 KB closes the connection.
- **Server to client:** `order.status { orderId, status, at }` and `order.cancelled { orderId, at }`, sent to the order's room and to every device of the order's customer and courier. A device in two of those rooms hears it once. Events carry the minimum: an id, a fact and a timestamp (ISO 8601). A client that needs more calls `GET /orders/:id`. **Add fields, never rename or remove one:** there is no /v1 to hide behind.
- **Errors** have no status codes, so one shape is sent as an `exception` event: `{ status: "error", code, message }` with code `UNAUTHENTICATED`, `INVALID_REQUEST`, `NOT_FOUND` or `TOO_MANY_WATCHES`. A stranger's order and a missing order give the **identical** `NOT_FOUND` (existence is a secret); the truth goes in the log.
- **The REST API is the truth; a socket is a hint that it changed.** After any reconnect a client must re-join what it was watching **and** re-fetch, because rooms live on the server and events may have been missed.
- **The service never knows what a socket is.** `OrdersService` emits an in-process application event and the gateway listens. The bus is in memory (gone on restart; not a queue: Day 68).
- **Logs:** ids only (`connected user=2 socket=...`), never an address or a token.

## 14. AI (Day 67)

- **An AI call is a slow, metered, non-deterministic, occasionally wrong HTTP call.** It sits behind `AiService` (`complete`, `stream`); the provider is chosen in one place (`AiModule`, `AI_DRIVER`: `fake` in development, `openai` in production). The fake needs no key and no network and is what the tests and CI use.
- **Never on the critical path.** No AI call inside placing an order, and none inside a request that someone waits on. A support message returns `201` at once with `triageStatus: PENDING`; the classification runs in the background (an in-process listener today, a queue on Day 68) and the status becomes `CLASSIFIED`, or `FALLBACK` when the model could not be used.
- **A provider failure is never a customer's problem.** Not JSON, an invented value, an extra field, an error, a timeout, a spent budget: every one gives the same answer, `OTHER` / `LOW` with `triageStatus: FALLBACK` and the reason in the audit block, and a human triages it.
- **A prompt is code.** It lives in a file (`src/support/prompts/triage.system.md`), loaded at startup, reviewed in a pull request, with a twenty-case evaluation set. The instruction goes in the `system` role and the customer's text goes in the `user` role and nowhere else: never concatenated.
- **The model's answer is untrusted input** and is validated with a DTO (`@IsIn` on both fields, extra fields refused). That validation is also the injection defence: whatever the model was persuaded to say, only one of the five categories can be stored. Validation cannot catch a valid but wrong answer, so a human reviews the queue.
- **Send the least text.** Phone numbers, emails, links, long numbers and the author's own name are removed before the prompt is built, in one function, and the audit block records exactly what was sent. A message is at most 1000 characters (every character is a token).
- **Guards on the call:** a timeout (`AI_TIMEOUT_MS`, 10 s), at most 2 retries of 429/5xx only (never a 400), a `max_tokens` ceiling, a cache keyed on a hash of the whole input (temperature 0 only), and a daily token budget (`AI_DAILY_TOKEN_BUDGET`) that fails closed. Every call logs `ms`, `inTok`, `outTok` and `cached`; **no log line ever carries a customer's message, a phone number, a key or a completion.**
- **Draft, never decide.** A model may draft or label something a person reviews; it must never decide anything consequential (refunds, totals, which courier is nearest). A generated description is labelled as a suggestion and is never published without the restaurant's approval.
- **Streaming:** a dish-description draft streams over `/dishes` (`draftDescription { dishId }`; events `dish.description.chunk`, `.done`, `.failed`) to the requesting client only. A client must discard a draft that does not end in `done`. Drafts are limited per user per hour (`AI_DRAFTS_PER_HOUR`, because the HTTP rate limiter does not reach a socket), one at a time per connection, and a disconnect stops the generation.
- **Support routes:** `POST /support-messages` (any login; 20 an hour per address), `GET /support-messages` (staff see all and filter by category and urgency; a customer sees their own), `GET /support-messages/:id` (the owner or staff; anyone else gets the same 404 as a missing message). Only staff see the audit block.


## 15. Day 72 — Dish updates and logout

### `PATCH /dishes/:id`

- A partial update changes only the fields supplied. The current writable fields are `name` and `priceSantim`; an empty body is a 400.
- `restaurantId` is immutable. A dish cannot be moved between restaurants through PATCH.
- The caller must be staff or a restaurant-role user whose token `restaurantId` matches the dish's restaurant. The role guard answers broad eligibility; `DishPolicy` and `DishManageGuard` enforce resource ownership.
- Success is 200 with the updated dish. Invalid/empty input is 400, unauthenticated is 401, wrong owner/role is 403, and unknown dish is 404.
- An update to the current menu price never changes an existing order: the order has already captured the dish name and price at order time.

### `POST /auth/logout`

- Requires a valid access token and returns 204 with an empty body.
- Clears the user's current refresh-token hash. Any copy of that refresh token can no longer be used.
- The application currently stores one refresh-token hash per user. Logging out therefore revokes refresh on all devices, not only the device that made the request.
- Access tokens are stateless and remain valid until their expiry (normally within 15 minutes). The client must discard both tokens locally.


## 16. Day 73 — Route authorization and event consumers

### Order creation authorization

- POST /orders requires a bearer token and the customer or staff role.
- A courier or restaurant role is refused with 403. An unauthenticated caller is refused with 401.
- The customer owner is always taken from the authenticated token; the request body cannot choose customerId.

### Dish update authorization

- PATCH /dishes/:id is restricted to staff or the restaurant-role user whose token restaurantId matches the dish.
- DishManageGuard loads the dish once, and DishPolicy evaluates the resource ownership rule. A different restaurant receives 403 because the public dish is visible but not theirs to manage.
- UpdateDishDto exposes only name and priceSantim; restaurantId and any other undeclared field receive 400 from strict validation.

### Domain events, realtime and jobs

- OrdersService emits order.status.changed with the order and the previous status. It imports neither Socket.IO nor BullMQ.
- OrdersGateway publishes a minimal order.status payload to the authorized order audience.
- OrderStatusNotificationListener listens separately and asks NotificationsService to enqueue order-status-changed with only orderId, from and to. The worker loads the current order and sends the customer email with an idempotency key. A send failure throws so BullMQ can retry.
- A status queue-add failure is logged without failing the HTTP status change; the status notification can be lost during a Redis outage. It is a documented reliability gap, not a transactional guarantee.
- DishesService emits dish.updated with the dish id, owning restaurant id and current price in santim. The gateway sends a small dish.updated payload to restaurant:{restaurantId} only. It does not send to customer or global rooms.
- Logout and image replacement emit no live event or job. Customer menu rooms are not added; menu changes are delivered to the restaurant that owns the menu.

The executable route matrix is scripts/authz-matrix.sh; Day 73's security runner includes attacks 11–13 in attack.mjs.


## 17. Day 76 — Data contracts, serialization and validation

This section defines the data contract used by the Day 76 data pack. It is a persistence-facing example for Module 5; it does not silently change the existing Day 75 REST request or response contract.

### 17.1 Six canonical forms

| Concern | Canonical form | Example | Rule |
|---|---|---|---|
| Money | Integer santim | `125500` | Never store or transmit ETB as a binary floating-point amount. |
| Currency | ISO 4217 code | `"ETB"` | Carry the currency with an amount; do not infer it. |
| Timestamp | ISO-8601 UTC string | `"2026-03-14T08:22:41Z"` | Use the `Z` suffix; do not send locale-formatted dates. |
| Local display time | IANA timezone identifier | `"Africa/Addis_Ababa"` | Convert from UTC at the display edge only (EAT is UTC+03:00). |
| Phone | Canonical international form | `"+251911234567"` | Normalize accepted local input before persistence or export. |
| Identifier | String | `"ord_4192"` | Do not serialize long identifiers as JSON numbers. |

The example document in [order.json](../order.json) includes all six decisions. `displayTimeZone` is display metadata; it does not replace the UTC timestamp.

**Compatibility with the current Module 4 code:** the Day 75 `Order` domain type currently uses a numeric `id`, has no `placedAt` property, and the create-order DTO accepts the fields `customer`, `area`, `restaurantId`, `paymentMethod`, optional `phone`, and `lines`. The service sets the status and calculates `totalSantim`; a client must never send its own total. The current service also stores the supplied optional phone value as received. Therefore, the Day 76 document is a target serialized/persistence representation, not a claim that the existing in-memory model already has these fields or transformations. Mapping numeric API IDs to string document IDs, adding a persisted timestamp, and normalizing phones are explicit Module 5 migration tasks.

### 17.2 JSON and JSON Schema

The [order.schema.json](../order.schema.json) file uses JSON Schema Draft 2020-12. It requires every declared field, checks nested records and item arrays, constrains values, and sets `additionalProperties: false` at each object level. The three negative fixtures are [bad-1.json](../bad-1.json), [bad-2.json](../bad-2.json), and [bad-3.json](../bad-3.json).

The example is a complete order document, not the `POST /api/v1/orders` request body. JSON has six value types: string, number, boolean, null, array and object. It has no native date, decimal, integer/float distinction or comment syntax. A successful `JSON.parse` proves syntax only; it does not prove the payload meets this contract.

JSON Schema checks shape and individual field constraints. The application still checks relationships and domain rules: the restaurant exists and is open, every selected dish belongs to that restaurant, and the total is calculated from server-side menu prices. The arithmetic identity for this fixture is:

`2 × 32000 + 1 × 28500 + 4 × 7000 + 5000 = 125500 santim`.

### 17.3 XML payment advice

XML remains an integration format for bank and telecom systems. The declaration identifies UTF-8, elements carry values, attributes carry metadata, and namespaces distinguish vocabularies.

Worked input:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<PaymentAdvice xmlns="urn:cbe:payments:v1"
               xmlns:ae="urn:addiseats:v1">
  <Reference>CBE-2026-0314-88214</Reference>
  <ValueDate>2026-03-14</ValueDate>
  <Amount currency="ETB">1255.00</Amount>
  <Debtor>
    <Name>Almaz Bekele</Name>
    <Account>1000234567890</Account>
  </Debtor>
  <ae:OrderRef status="settled">ord_4192</ae:OrderRef>
  <Narrative>Addis Eats order &amp; delivery</Narrative>
</PaymentAdvice>
```

The corresponding JSON mapping is:

```json
{
  "reference": "CBE-2026-0314-88214",
  "valueDate": "2026-03-14",
  "amountSantim": 125500,
  "currency": "ETB",
  "debtor": {
    "name": "Almaz Bekele",
    "account": "1000234567890"
  },
  "addisEatsOrderRef": "ord_4192",
  "paymentStatus": "settled",
  "narrative": "Addis Eats order & delivery"
}
```

The XML `currency` attribute becomes an explicit JSON property; the `ae` namespace is represented by an unambiguous property name; the namespace URI is retained in the integration mapping/documentation. XML element text becomes JSON values. Reserved XML characters must be escaped (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`). Validate incoming XML against its XSD before mapping it into the domain model.

### 17.4 CSV menu export and conversion

The [menu.csv](../menu.csv) file contains six rows. It demonstrates a comma inside a quoted field, a quote escaped by doubling it, UTF-8 Unicode text, and blank note fields. [menu.json](../menu.json) is the manually mapped JSON result.

Conversion rule for this file: a blank `note` column becomes JSON `null`, because the menu export defines a blank note as “no note supplied”. This is a column-specific semantic decision. CSV itself represents the blank field as an empty string; it does not encode JSON null. All other required columns must be present and non-empty. Read as UTF-8, remove a BOM if one exists, handle CRLF or LF, and treat incoming fields as text until they are deliberately converted. Excel is not the source of truth for phone numbers, long references or dates.

### 17.5 Validation boundary and error contract

Every request follows this order:

1. Receive raw bytes.
2. Deserialize and reject malformed syntax.
3. Validate the parsed value against its schema.
4. Normalize phone, money and time representations.
5. Copy only named, allowed fields into a domain type.
6. Execute the use case and its relationship/business checks.
7. Persist the accepted result.
8. Serialize the response using the same canonical forms.

Parsing is not validation. Validation occurs once at the trust boundary; downstream services and repositories receive mapped domain values. Never spread the entire untrusted request object into a domain record.

For a schema-validation response, the Day 76 teaching contract is:

```json
{
  "statusCode": 422,
  "code": "VALIDATION_FAILED",
  "message": "The request body does not match the order schema.",
  "fieldErrors": [
    {
      "pointer": "/items/0/qty",
      "rule": "minimum",
      "message": "must be greater than or equal to 1"
    }
  ]
}
```

**Existing API compatibility note:** the Day 75 Module 4 standard above defines a five-field error envelope (`statusCode`, `message`, `path`, `timestamp`, `requestId`) and currently maps request-format/validation failures to HTTP 400. The Day 76 slide describes HTTP 422 with `code` and `fieldErrors`. These are not the same contract. The example above records the Day 76 schema-validation teaching shape; it is not implemented by the current NestJS API. Do not change the existing v1 behavior accidentally. Before wiring a schema validator into a live route, deliberately choose whether to adapt pointer/rule details into the existing v1 envelope or introduce the new 422 shape through a reviewed, versioned API change.

For the three fixtures, the predicted results are:
- `bad-1.json`: `/customer/phone` fails the canonical +251 pattern.
- `bad-2.json`: `/items/0/qty` fails the minimum of 1.
- `bad-3.json`: the root object rejects the unexpected `role` property.

The schema cannot prove that an item SKU exists in a restaurant menu or that a client-calculated total matches current menu prices. Those are domain checks, and the total remains server-calculated.

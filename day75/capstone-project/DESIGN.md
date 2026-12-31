# Addis Eats API — Backend Capstone Design

**Module:** 4 — NestJS backend capstone  
**Design baseline:** Day 70 integration handover, reconciled through Day 74  
**Implementation update:** Day 74 documentation and observability handover  
**Application:** Addis Eats API  
**Status:** Implementation and verification handover for Day 74 polish and Day 75 review  
**Scope:** Backend only. No frontend is part of this submission.

> This document carries the Day 71 design and Day 72–74 implementation forward through the Day 74 assessment handover. It distinguishes verified behavior from accepted gaps; it does not claim that in-memory stores, process-local throttling or the in-process event bus provide multi-instance durability.

## Day 80 persistence update — 2026-12-31

The Day 74 baseline was extended with Prisma 6.19.3 and the existing Day 78 PostgreSQL schema. The users and orders repositories now use PostgreSQL; order lines are created atomically with their order, and order-list filters/sort/pagination execute inside the repository query. The Nest health route now runs a database readiness query. REST and WebSocket order lookups await the asynchronous repository.

The public route paths, request bodies, response DTOs and Swagger operation contracts are preserved. Controller methods expose Promise return types for asynchronous service calls. The Postman collection itself is unchanged.

This is **partial persistence**, not the completed Day 80 homework mini-project: restaurant/dish catalogs, support/triage and image metadata still use in-memory repositories. No build, Postman run or PostgreSQL integration test has yet been executed against a local database for this commit. See [docs/database.md](./docs/database.md) and [GAPS.md](./GAPS.md) before treating the work as verified.

## Day 72 implementation record

- Added `PATCH /api/v1/dishes/{id}` with an optional-field DTO, immutable `restaurantId`, `DishPolicy`, `DishManageGuard` and `@CurrentDish()`.
- Added `POST /api/v1/auth/logout`. It clears the user's single stored refresh-token hash; refresh is revoked across devices, while already-issued access tokens remain valid until expiry (normally no more than 15 minutes).
- Extracted the order state transition table into `orders/order.transitions.ts` and added table-driven tests for all 25 source/target pairs.
- The nested restaurant-menu route, server-side unit-price snapshots, common `Page<T>` shape and santim-valued money were already present in the Day 70 implementation. Day 72 adds regression assertions rather than duplicate implementations.
- The Day 72 historical OpenAPI snapshot contained 24 HTTP operations. Day 72 CI run [#7](https://github.com/tsega-ab1/codeops-portfolio/actions/runs/50019184979) passed `npm ci`, `npm run build`, 24 Jest suites (278 tests) and `npm run test:api:check` (56 requests, 29 expected refusals, all test/pre-request scripts parse). The later Day 73 CI run #10 closed the full Newman verification gap with 62 requests and 66 assertions passing.

## 1. Purpose and scope

Addis Eats is a versioned REST API for restaurant discovery, menus, customer orders, delivery fees, authentication, support, notifications and operational workflows. The API is implemented with NestJS and TypeScript. It exposes JSON over HTTP under `/api/v1`, with Swagger/OpenAPI documentation and selected real-time and background capabilities.

### In scope

- Public restaurant and dish discovery, menu browsing and delivery-fee lookup.
- User registration, login, access-token authentication and refresh-token rotation.
- Order creation, ownership-aware reads, cancellation and controlled status transitions.
- Restaurant and dish management, including image upload and replacement.
- Shared validation, authorization, error mapping, request correlation, logging and security controls.
- Notifications, support triage, real-time order updates and background jobs as backend capabilities.

### Out of scope

- A web, mobile or desktop frontend.
- Payment-provider settlement or a production financial ledger.
- Production deployment topology, infrastructure provisioning and operational SLAs.
- The full all-endpoint persistent database mini-project and one real-PostgreSQL integration test per endpoint. Day 80 delivers users/orders persistence; the remaining in-memory repositories are listed in GAPS.md.

### Design goals

1. Keep business rules in feature services and policies rather than controllers.
2. Make the HTTP contract predictable: versioned routes, consistent collection and error shapes, explicit status codes.
3. Enforce authentication, role and resource-level authorization on the server.
4. Keep cross-cutting behavior centralized and testable.
5. Record limitations honestly so the next build days can close them without silently changing the contract.

## 2. Data model

### 2.1 Conceptual entities

The following is the logical domain model represented by the current application. It is a design model, not a claim that SQL tables or migrations already exist.

| Entity | Important attributes | Relationships / purpose |
|---|---|---|
| **User** | id, email, passwordHash, roles[], restaurantId? | Account identity. A user can place many orders and own support messages. Roles include customer, courier, restaurant and staff. |
| **Restaurant** | id, name, area, isOpen, image keys/metadata | Has many dishes and orders. A restaurant-role user is associated with a restaurant. |
| **Dish** | id, restaurantId, name, priceSantim, image keys/metadata | Belongs to exactly one restaurant; may appear in many order lines. |
| **Order** | id, customer, customerId, courierId?, restaurantId, area, status, paymentMethod, totalSantim, telebirrPhone? | Belongs to a customer and restaurant; may be assigned to a courier; contains order-line snapshots. |
| **OrderLine** | dishId, name snapshot, quantity, unit price snapshot | Belongs to one order. The order retains the purchased name and price rather than relying on a future menu price. |
| **RefreshToken record** | userId, tokenHash, expiry / rotation state | Stores a hash of the refresh token so tokens can be rotated and old tokens rejected. |
| **SupportMessage** | id, ownerId, message, category, urgency, triageStatus, audit metadata | Owned by a user; AI triage is a draft classification and staff retain human review. |

### 2.2 Relationships

```mermaid
erDiagram
    USER ||--o{ ORDER : places
    USER ||--o{ SUPPORT_MESSAGE : owns
    USER ||--o{ REFRESH_TOKEN : has
    RESTAURANT ||--o{ DISH : offers
    RESTAURANT ||--o{ ORDER : receives
    USER o|--o{ ORDER : courier_assignment
    ORDER ||--|{ ORDER_LINE : contains
    DISH ||--o{ ORDER_LINE : referenced_by
```

**Relationship notes**

- A restaurant has many dishes; a dish belongs to one restaurant.
- An order belongs to one customer and one restaurant. A courier assignment is optional.
- An order contains one or more lines. Each line identifies a dish and captures the name and unit price used at purchase time.
- A user may have multiple roles. A restaurant-role user carries the associated `restaurantId`.
- Support messages are visible to their owner and staff; the AI audit block is staff-only.
- At the Day 74 design baseline, in-memory repositories were the runtime source. Day 80 adds Prisma mappings for the Day 78 schema and persistent user/order adapters; catalog and support repositories are still in-memory.

### 2.3 Domain invariants

| # | Invariant | Enforcement location |
|---:|---|---|
| 1 | A user cannot assign themselves a privileged role through registration or mass assignment. | Registration DTO, global validation pipe and explicit field assignment in Users/Auth services. |
| 2 | A refresh token is single-use; successful refresh rotates the pair and the old token is rejected. | Auth service and hashed refresh-token store. |
| 3 | A customer can read only their own orders; a courier can read only assigned orders; staff can read all. | OrderPolicy, OrderPolicyGuard and collection filtering in OrdersService. Unauthorized resource reads are hidden as 404. |
| 4 | The order customer identity comes from the authenticated principal, not a client-supplied owner id. | OrdersService uses the authenticated request user; CreateOrder DTO does not define an owner identity field. |
| 5 | The server calculates order totals from menu prices; clients cannot submit or override the total. | CreateOrder DTO, OrdersService pricing logic and whole-santim money representation. |
| 6 | Every ordered dish must belong to the selected restaurant's menu. | OrdersService relationship validation; mismatch maps to 422. |
| 7 | A closed or missing restaurant cannot accept an order. | OrdersService checks restaurant existence first (404), then open state (409). |
| 8 | Order status may move only along the documented state machine; terminal states cannot move again. | OrdersService transition validation; invalid transition maps to 409. |
| 9 | Only staff or the customer-owner while PENDING may cancel an order. | OrderPolicy / OrderPolicyGuard; staff cancellation is idempotent under the DELETE contract. |
| 10 | Only staff or the assigned courier may update order status, subject to allowed state transitions. | Role/policy guard plus OrdersService transition validation. |
| 11 | Image metadata and storage paths are not trusted from the upload request; accepted images are decoded and re-encoded. | Image pipeline, magic-byte detection, Sharp validation and StorageService. |
| 12 | API errors expose the standard five-field response and never expose stack traces or secrets. | Global AllExceptionsFilter and structured logger redaction. |

### 2.4 Order state machine

```mermaid
stateDiagram-v2
    [*] --> PENDING : order created
    PENDING --> PREPARING : accepted
    PENDING --> CANCELLED : customer / staff
    PREPARING --> ON_THE_WAY : courier pickup
    PREPARING --> CANCELLED : staff
    ON_THE_WAY --> DELIVERED : delivery completed
    DELIVERED --> [*]
    CANCELLED --> [*]
```

Allowed transitions:

| Current state | Allowed next state(s) |
|---|---|
| PENDING | PREPARING, CANCELLED |
| PREPARING | ON_THE_WAY, CANCELLED |
| ON_THE_WAY | DELIVERED |
| DELIVERED | None — terminal |
| CANCELLED | None — terminal |

Authorization and state validity are separate checks: a caller may have permission to attempt an action, while the current state can still reject it with 409.

The Day 72 transition table and its 25-pair spec intentionally contain **five** valid status-to-status moves. The teaching deck's statement that six of the 25 pairs pass conflicts with its own listed arrows and the Day 71 design. The sixth arrow in the diagram is order creation from the initial state into PENDING; it is not a transition between two of the five order statuses. No sixth status-to-status move has been invented.

## 3. API contract

**Base URL:** `/api/v1`  
**Authentication:** `Authorization: Bearer <accessToken>` on protected routes. Public routes are explicitly identified below.  
**Specification source:** the committed `openapi.json` generated from the current Day 74 application code. The table below lists all 27 HTTP operations currently documented; it is not a promise that unlisted future routes already exist.

### 3.1 Endpoint inventory

| Method and path | Access | Success | Important refusal codes / behavior |
|---|---|---:|---|
| `GET /health` | Public | 200 | 408; health route is exempt from throttling. |
| `POST /auth/register` | Public | 201 | 400 validation, 409 conflict, 429 throttled. Creates a customer account. |
| `POST /auth/login` | Public | 200 | 400 malformed input, 401 invalid credentials, 429 throttled. Returns access and refresh tokens. |
| `POST /auth/refresh` | Refresh-token holder | 200 | 400 malformed input, 401 invalid/expired/reused token, 429 throttled. Rotates both tokens. |
| `POST /auth/logout` | Bearer | 204 | 401 unauthenticated. Clears the user's current refresh-token hash; access tokens are not revoked early. |
| `GET /auth/me` | Bearer | 200 | 401 missing/invalid token. Returns the authenticated user's identity and roles. |
| `GET /orders` | Bearer | 200 | 400 invalid query, 401 unauthenticated. Returns only orders the caller may read. |
| `POST /orders` | Customer or staff (Bearer) | 201 | 400 validation, 401 unauthenticated, 403 courier/restaurant role refused, 404 missing restaurant, 409 closed restaurant, 422 dish/restaurant mismatch. |
| `GET /orders/{id}` | Bearer | 200 | 400 malformed id, 401 unauthenticated, 404 missing or not visible. |
| `DELETE /orders/{id}` | Bearer | 204 | 400 malformed id, 401 unauthenticated, 403 disallowed cancellation, 404 hidden/missing. Empty response; idempotent contract. |
| `PATCH /orders/{id}/status` | Bearer | 200 | 400 invalid input, 401 unauthenticated, 403 disallowed actor, 404 hidden/missing, 409 invalid transition. |
| `GET /restaurants/{restaurantId}/orders` | Bearer | 200 | 400 malformed id/query, 401 unauthenticated, 404 missing/hidden restaurant. Role and ownership filtering applies. |
| `GET /delivery-fees` | Public | 200 | 400 invalid/missing area. Returns canonical area and fee in santim. |
| `GET /restaurants` | Public | 200 | 400 invalid query. Supports filtering/search/sort/pagination. |
| `POST /restaurants` | Staff / authorized role | 201 | 400 validation, 401 unauthenticated, 403 insufficient role. |
| `GET /restaurants/{id}` | Public | 200 | 400 malformed id, 404 not found. |
| `POST /restaurants/{id}/image` | Staff or owner restaurant user | 201 | 400 malformed upload, 401, 403, 404, 413 size, 422 invalid image, 429. |
| `GET /dishes` | Public | 200 | 400 invalid query. Supports search/sort/pagination. |
| `POST /dishes` | Staff or authorized restaurant user | 201 | 400 validation, 401, 403, 404 restaurant missing. |
| `GET /dishes/{id}` | Public | 200 | 400 malformed id, 404 not found. |
| `PATCH /dishes/{id}` | Staff or owner restaurant user | 200 | 400 malformed/empty patch or undeclared field, 401 unauthenticated, 403 wrong owner/role, 404 missing dish. |
| `POST /dishes/{id}/image` | Staff or owner restaurant user | 201 | 400 malformed upload, 401, 403, 404, 413 size, 422 invalid image, 429. |
| `GET /restaurants/{restaurantId}/dishes` | Public | 200 | 400 malformed id/query, 404 restaurant missing. |
| `GET /restaurants/{restaurantId}/dishes/{dishId}` | Public | 200 | 400 malformed id, 404 restaurant or dish missing / dish not in parent menu. |\n| `POST /support-messages` | Bearer (message owner comes from token) | 201 | 400 invalid text, 401 unauthenticated, 429 support-message rate limit. Triage is asynchronous. |\n| `GET /support-messages` | Bearer | 200 | 400 invalid query, 401 unauthenticated. Staff see all; other users see their own messages. |\n| `GET /support-messages/{id}` | Bearer | 200 | 400 malformed id, 401 unauthenticated, 404 missing or not visible. Staff also see the triage audit block. |

The route list is taken from the current Day 74 OpenAPI snapshot. The inventory covers all 27 HTTP operations, including the three support-message routes. Role and policy checks are more specific than a simple role label: order visibility depends on ownership/assignment, dish updates use DishPolicy, and restaurant image/menu writes are restricted to the restaurant associated with the caller.

### 3.2 Request and response conventions

- **Collections:** `{ items, total, limit, offset }`. `total` is counted before paging. Defaults are limit 20 and offset 0; limit is 1–50.
- **Single resources:** return the resource object directly; no `data` envelope.
- **Errors:** `{ statusCode, message, path, timestamp, requestId }`. Validation `message` may be an array. Stack traces are never returned.
- **Request correlation:** every response carries `x-request-id`; the same identifier appears in the error body and structured request logs.
- **Money:** integer santim only (for example, 32000 means ETB 320.00). No floating-point currency totals.
- **Create order:** client sends customer-facing name, area, restaurantId, payment method and dish lines (`dishId`, `quantity`). The server derives owner from the token and calculates total from current dish prices.
- **Pagination and query controls:** reserved names are `limit`, `offset`, `sort`, `fields`, `q`, `after`. Unknown/invalid query values return 400 where the API standard specifies validation.
- **Image upload:** multipart form with one field named `file`; accepted content is validated by bytes and re-encoded to WebP. Public image URLs are derived from storage keys.

### 3.3 Status code policy

| Code | Meaning in this API |
|---:|---|
| 200 | Successful read or PATCH. |
| 201 | Resource created or image uploaded/replaced. |
| 204 | Successful idempotent DELETE; no response body. |
| 400 | Malformed request, validation failure or unsupported query value. |
| 401 | Missing, invalid or expired authentication. |
| 403 | Authenticated caller is known but cannot perform the action. |
| 404 | Missing resource or intentionally hidden resource. |
| 408 | Server-side request timeout. |
| 409 | Current resource state conflicts with the requested operation. |
| 413 | Request or uploaded file exceeds the configured size limit. |
| 422 | Well-formed input violates a domain relationship or content constraint. |
| 429 | Request rate exceeded. |
| 500 | Unexpected server failure; response is generic and details remain in logs. |

### 3.4 Authentication and authorization

- The JWT access token is short-lived (15 minutes); refresh tokens are longer-lived (7 days), stored as hashes and rotated on use.
- The global JWT guard protects routes by default; `@Public()` is the explicit exception.
- `RolesGuard` handles broad role eligibility. `OrderPolicy` handles order ownership, assignment and action-specific rules; `DishPolicy` and `DishManageGuard` restrict menu updates to staff or the owning restaurant.
- A resource a caller cannot see is hidden with 404. A caller who can see a resource but cannot perform the requested action receives 403.
- The restaurant role is associated with a `restaurantId`; menu and image operations must be scoped to that restaurant. POST /orders is customer/staff only; restaurant and courier roles are denied at the role guard.
- `POST /auth/logout` now revokes the current refresh-token hash. Because the current user record stores only one hash, logout revokes refresh for all devices. It does not invalidate existing stateless access tokens before expiry.

## 4. Backend architecture

### 4.1 Four-layer request architecture

```mermaid
flowchart TD
    Client[HTTP client / API consumer]
    Edge[HTTP edge: main.ts\nrequest ID, Helmet, CORS, parsers]
    Guards[Global guards\nthrottle, JWT, roles / policy]
    Controller[Feature controllers\nroute + DTO boundary]
    Service[Feature services\nbusiness rules and orchestration]
    Ports[Interfaces / provider tokens\nrepositories, storage, mail, AI]
    Adapters[Adapters\nin-memory stores, local storage, mail/AI providers, Redis queues]
    Client --> Edge --> Guards --> Controller --> Service --> Ports --> Adapters
    Service --> Events[Domain/application events]
    Events --> Async[Notifications, realtime and job consumers]
```

The controller translates HTTP input into application calls. DTOs validate request shape at the boundary. Services own business rules and orchestration. Interfaces isolate infrastructure so adapters can change without rewriting domain logic.

### 4.2 Nest module graph

The following graph reflects the current Nest module inventory rather than the simplified teaching-slide example.

```mermaid
flowchart TD
    App[AppModule]
    App --> Config[Config]
    App --> Logger[Logger]
    App --> Throttle[Throttler]
    App --> Events[EventEmitter]
    App --> Storage[Storage]
    App --> AI[Ai]
    App --> Queue[Queue / Redis]
    App --> Users[Users]
    App --> Auth[Auth]
    App --> Restaurants[Restaurants]
    App --> Dishes[Dishes]
    App --> Orders[Orders]
    App --> Support[Support]
    App --> Notifications[Notifications]
    App --> Realtime[Realtime]
    App --> Maintenance[Maintenance]
    App --> Jobs[Jobs]
    App --> Ops[Ops]
    App --> Health[Health]
    App -. development only .-> Debug[Debug]
    App -. development only .-> Concurrency[Concurrency demo]
    Auth --> Users
    Dishes --> Restaurants
    Orders --> Restaurants
    Orders --> Dishes
    Orders --> Notifications
    Notifications --> Users
    Notifications --> Restaurants
    Realtime --> Orders
    Realtime --> Dishes
    Realtime --> Restaurants
    Jobs --> Orders
    Jobs --> Notifications
    Jobs --> Support
    Jobs --> Users
    Jobs --> Maintenance
```

**Dependency rules**

- Auth depends on Users; it does not own user persistence.
- Orders depends on restaurants, dishes and notifications. Order events decouple the order service from the real-time gateway.
- Realtime authorizes subscriptions with the same resource policy used by HTTP.
- Jobs orchestrates feature services; feature modules do not depend on the worker module.
- `src/common/` is a shared code directory, not a Nest `CommonModule`.
- Debug and concurrency demo modules are excluded from production.
- The module graph contains no intentional `forwardRef()` relationship in the current implementation.

### 4.3 Cross-cutting request pipeline

1. Request ID middleware runs early in `main.ts`.
2. Helmet, CORS allow-list, static assets and 100 KB body parsers are configured at the HTTP edge.
3. Global guards run in order: throttling, JWT authentication, then role checks.
4. Global interceptors provide structured request logging and timeout behavior.
5. The global validation pipe rejects undeclared body fields and the global exception filter maps errors to the standard response.

## 5. Cross-cutting concerns

| Concern | Design / current owner |
|---|---|
| Configuration | Startup validation through ConfigModule and `validateEnv`; secrets are environment values, never committed. |
| Authentication | Argon2 password hashes, JWT access/refresh tokens, separate secrets, hashed refresh-token storage and rotation in Auth/Users. |
| Authorization | Global JWT guard, RolesGuard, policy decorators and resource policies in `src/common/`. |
| Validation | DTO decorators and global edge-aware validation pipe; request bodies reject undeclared fields. |
| Error handling | Domain errors map centrally through `all-exceptions.filter.ts` to the documented HTTP statuses and five-field shape. |
| Logging | Pino structured JSON to stdout; requestId and handler metadata; sensitive fields such as authorization, passwords and phone numbers are redacted. |
| Security | Helmet, exact CORS allow-list, body-size limits, throttling and production route restrictions. |
| Rate limiting | Global and stricter auth-route limits; current counters are in-memory, not shared across instances. |
| File storage | StorageService abstraction; local disk adapter currently stores generated keys; Sharp pipeline re-encodes validated images as WebP. |
| Notifications | NotificationsService composes transactional messages and calls MailerService; queue-backed retries exist, but outage fallback is not durably guaranteed. |
| Real-time | Socket.IO `/orders` namespace; token verified at connect, authorized order rooms, minimal events; REST remains the source of truth. |
| AI support | AiService provider abstraction; fake provider for deterministic development/tests; output is schema-validated and human-reviewed. |
| Background work | BullMQ/Redis queues, processors and maintenance jobs; QueueModule owns the shared Redis connection. |
| API documentation | Swagger at `/docs` outside production; `openapi.json` committed and regenerated with `npm run export:openapi`. |

### Operational configuration notes

- JWT access and refresh secrets must be different and at least 32 characters.
- `SEED_PASSWORD` is required for development seed accounts and must meet the configured minimum.
- `CORS_ORIGINS`, `THROTTLE_LIMIT`, `THROTTLE_STRICT_LIMIT`, `THROTTLE_REGISTER_LIMIT`, `LOG_LEVEL`, storage, mail and AI provider settings are environment-configured.
- The application does not claim production readiness from local adapters: production mail, AI credentials, object storage, TLS termination and shared throttling still require deployment configuration.

## 6. Architecture decision records

### ADR-001 — Version the HTTP API in the URI

- **Status:** Accepted
- **Context:** Clients need an explicit and testable compatibility boundary.
- **Decision:** All REST routes live under `/api/v1`; unversioned `/api` routes are not aliases.
- **Consequences:** Version is visible in logs, curl commands and documentation. Breaking changes require a new API version; additive endpoints and optional fields do not.

### ADR-002 — Use a consistent response contract without a global data envelope

- **Status:** Accepted
- **Context:** Collection pagination and error handling must be predictable without wrapping every single resource.
- **Decision:** Collections use `{ items, total, limit, offset }`; single resources are bare objects; errors use the five-field standard shape.
- **Consequences:** Clients can implement one collection and error strategy. A future change to wrap all resources would be a breaking API change.

### ADR-003 — Store and calculate money as integer santim

- **Status:** Accepted
- **Context:** Floating-point arithmetic can introduce rounding errors in currency calculations.
- **Decision:** Prices and totals are whole santim integers; the server calculates order totals from dish prices.
- **Consequences:** Arithmetic is deterministic and clients cannot tamper with totals. Display layers convert santim to ETB formatting without changing stored values.

### ADR-004 — Separate role checks from resource-level policies

- **Status:** Accepted
- **Context:** A role alone cannot decide whether a customer owns an order or a courier is assigned to it.
- **Decision:** RolesGuard handles broad role eligibility; OrderPolicy and policy guards handle ownership, assignment and action rules; services enforce state transitions.
- **Consequences:** Authorization rules are centralized and reusable across HTTP and Socket.IO. Hidden resources return 404 while forbidden actions on visible resources return 403.

### ADR-005 — Keep infrastructure behind provider interfaces and event/queue boundaries

- **Status:** Accepted
- **Context:** Mail, AI, storage, persistence and asynchronous processing should not be hard-wired into controllers or core business services.
- **Decision:** Use provider abstractions (StorageService, MailerService, AiService and repository interfaces), application events and BullMQ consumers.
- **Consequences:** Local/fake adapters support development and tests, while production adapters can be substituted. In-memory repositories, local storage and queue outage fallback remain limitations until their respective modules are completed.

## 7. Closure record — no unresolved design/code divergences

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

## Submission checklist

- [x] Purpose, scope and explicit backend-only boundary.
- [x] Conceptual data model, relationships and ER diagram.
- [x] Domain invariants with enforcement locations.
- [x] Six-state order transition model and legal transitions.
- [x] Complete Day 72–74 OpenAPI endpoint inventory (27 operations, including support).
- [x] Request/response conventions, authentication, authorization and status-code policy.
- [x] Four-layer architecture and actual Nest module graph.
- [x] Cross-cutting concerns and ownership.
- [x] Five ADRs with context, decision, consequences and status.
- [x] Day 72 and Day 73 closure records plus accepted gaps and Day 74 ownership.
- [x] Verification commands with honest caveats.

**Implementation references:** README.md, GAPS.md, SECURITY.md, docs/api-standard.md, docs/api-audit.md, docs/architecture/module-graph.md, openapi.json, scripts/authz-matrix.sh, attack.mjs and the Postman collection in this folder.

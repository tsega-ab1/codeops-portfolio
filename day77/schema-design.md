# Addis Eats — Relational Schema Design

**Target:** PostgreSQL logical model for the Day 75 Module 4 NestJS API  
**Design level:** 3NF, before SQL DDL  
**Source baseline:** actual `day75/capstone-project` types, repository contracts and design notes, reconciled with the Day 77 lecture.

## 1. Design decisions

1. Use a generated surrogate `BIGINT` primary key for durable entities. Keep natural identifiers as `UNIQUE` constraints.
2. Represent a user’s roles in a child relation rather than storing a PostgreSQL array. Each role is one row and the allowed role set is constrained.
3. Keep one user table for customer, courier, restaurant and staff accounts because that is what the existing API implements.
4. Store menu prices as integer santim. Store the purchase-time name and unit price on each order line as historical snapshots.
5. Resolve the orders ↔ dishes many-to-many relationship through `order_items`.
6. Use foreign keys and domain constraints as a second, independent correctness layer beneath API validation.
7. Keep image bytes in object/local storage. The relational store keeps storage keys and metadata only.
8. Keep variable delivery-event and courier-telemetry documents in MongoDB, not as an unbounded collection of nullable PostgreSQL columns.
9. Keep queue execution/worker coordination in Redis/BullMQ. The relational model does not pretend that Redis job marks already live in PostgreSQL.
10. Add a payment-settlement relation only as a documented future extension: the current Module 4 scope explicitly excludes a production payment ledger.

## 2. Core relations

Logical types below are PostgreSQL-oriented design types, not executable DDL.

### USERS

| Attribute | Type | Null? | Key / rule |
|---|---|---|---|
| id | BIGINT | No | PK, generated surrogate |
| email | VARCHAR(254) | No | UNIQUE natural candidate key |
| password_hash | TEXT | No | Store only the Argon2 hash |
| refresh_hash | TEXT | Yes | Current hashed refresh token; NULL means logged out |
| restaurant_id | BIGINT | Yes | FK → RESTAURANTS.id, ON DELETE RESTRICT; set only for a restaurant-role account |
| created_at | TIMESTAMPTZ | No | Default current UTC instant |

**Notes:** A single account can have several roles. The current API supports one optional `restaurantId` for a restaurant-role user. The application must verify that a non-null `restaurant_id` belongs to an account with the `restaurant` role; that cross-table rule cannot be expressed as an ordinary row-local CHECK.

### USER_ROLES

| Attribute | Type | Null? | Key / rule |
|---|---|---|---|
| user_id | BIGINT | No | PK part; FK → USERS.id, ON DELETE CASCADE |
| role | VARCHAR(16) | No | PK part; CHECK IN customer, courier, restaurant, staff |

**Key:** composite PK `(user_id, role)`. It prevents duplicate role rows for one user. The role list is the same four-role set used by the current API.

### RESTAURANTS

| Attribute | Type | Null? | Key / rule |
|---|---|---|---|
| id | BIGINT | No | PK, generated surrogate |
| name | VARCHAR(120) | No | Restaurant display name |
| area | VARCHAR(20) | No | CHECK IN Bole, Kazanchis, Piassa, Megenagna |
| is_open | BOOLEAN | No | Explicit open/closed state |
| image_asset_id | BIGINT | Yes | UNIQUE FK → MEDIA_ASSETS.id, ON DELETE SET NULL |
| created_at | TIMESTAMPTZ | No | Default current UTC instant |

The current `Restaurant` type has `id`, `name`, `area`, `isOpen` and optional stored-image metadata. The asset relation replaces the embedded metadata in the persistence layer.

### DISHES

| Attribute | Type | Null? | Key / rule |
|---|---|---|---|
| id | BIGINT | No | PK, generated surrogate |
| restaurant_id | BIGINT | No | FK → RESTAURANTS.id, ON DELETE RESTRICT |
| sku | VARCHAR(80) | No | UNIQUE natural alternate key; proposed persistence/export field |
| name | VARCHAR(120) | No | Current menu label |
| price_santim | BIGINT | No | CHECK 1–10,000,000 |
| image_asset_id | BIGINT | Yes | UNIQUE FK → MEDIA_ASSETS.id, ON DELETE SET NULL |
| created_at | TIMESTAMPTZ | No | Default current UTC instant |

**Compatibility note:** the Day 75 `Dish` type currently uses a numeric `id`, `restaurantId`, `name`, `priceSantim` and optional image metadata; it has no `sku` property. The unique SKU is a proposed migration field for stable menu exports and the Day 76 data pack. Existing API routes continue to use numeric dish IDs unless a deliberate API migration changes that contract.

### ORDERS

| Attribute | Type | Null? | Key / rule |
|---|---|---|---|
| id | BIGINT | No | PK, generated surrogate |
| customer_user_id | BIGINT | No | FK → USERS.id, ON DELETE RESTRICT |
| courier_user_id | BIGINT | Yes | FK → USERS.id, ON DELETE RESTRICT; assigned courier if present |
| restaurant_id | BIGINT | No | FK → RESTAURANTS.id, ON DELETE RESTRICT |
| customer_name_snapshot | VARCHAR(80) | No | Validated name supplied for this order |
| area | VARCHAR(20) | No | CHECK IN Bole, Kazanchis, Piassa, Megenagna |
| status | VARCHAR(20) | No | CHECK IN PENDING, PREPARING, ON_THE_WAY, DELIVERED, CANCELLED |
| payment_method | VARCHAR(12) | No | CHECK IN CASH, TELEBIRR |
| telebirr_phone | VARCHAR(13) | Yes | Canonical +251 number; required by domain rule for TELEBIRR |
| delivery_fee_santim | BIGINT | No | CHECK >= 0; delivery fee agreed at order time |
| total_santim | BIGINT | No | CHECK >= 0; server-calculated order total |
| placed_at | TIMESTAMPTZ | No | Default current UTC instant |

**Notes:**
- The customer identity is always taken from the authenticated user, never from the request body.
- A courier assignment is optional; if present, the referenced user must hold the courier role. This cross-table role rule is enforced by the application/service or a carefully designed database trigger.
- `customer_name_snapshot` is not the account key. The current User record has no profile-name attribute, and an order should retain the name supplied at order time.
- The Day 75 `Order` type does not yet contain `placedAt` or `deliveryFeeSantim`; the persistent model adds both. Day 76's example stores the delivery fee separately and includes it in the order total.
- **Runtime compatibility:** the current in-memory `OrdersService` total is the sum of dish prices only; it does not currently persist a separate delivery-fee snapshot. The PostgreSQL migration must deliberately add `delivery_fee_santim` and calculate `total_santim = SUM(quantity × unit_santim_snapshot) + delivery_fee_santim`. Do not describe this target behavior as already implemented in Day 75.
- The current API stores the user-supplied TeleBirr number in the order. Day 76 establishes the desired canonical +251 form, so the persistence boundary must normalize accepted `09...` values before storage.

### ORDER_ITEMS

| Attribute | Type | Null? | Key / rule |
|---|---|---|---|
| order_id | BIGINT | No | PK part; FK → ORDERS.id, ON DELETE CASCADE |
| dish_id | BIGINT | No | PK part; FK → DISHES.id, ON DELETE RESTRICT |
| quantity | INTEGER | No | CHECK 1–20 |
| dish_name_snapshot | VARCHAR(120) | No | Menu name at purchase time |
| unit_santim_snapshot | BIGINT | No | CHECK > 0; price at purchase time |

**Key:** composite PK `(order_id, dish_id)`. This is the weak child relation: an order item has no independent business meaning without its order. The design stores one consolidated row per distinct dish per order; repeated request lines for the same dish must be consolidated before persistence. If the product later supports multiple customizations of the same dish in one order, add a line number or a generated line ID and make that change explicit.

**Delete rules:** deleting an order cascades to its item rows because they have no independent lifecycle. Deleting a dish referenced by an order is restricted so purchase history cannot lose its menu reference; snapshots preserve the purchased name and price as well.

### SUPPORT_MESSAGES

| Attribute | Type | Null? | Key / rule |
|---|---|---|---|
| id | BIGINT | No | PK, generated surrogate |
| customer_user_id | BIGINT | No | FK → USERS.id, ON DELETE RESTRICT |
| message_text | VARCHAR(1000) | No | CHECK length 1–1000 |
| created_at | TIMESTAMPTZ | No | UTC instant |
| triage_status | VARCHAR(12) | No | CHECK IN PENDING, CLASSIFIED, FALLBACK |
| category | VARCHAR(24) | Yes | CHECK IN DELIVERY_FAILURE, FOOD_QUALITY, PAYMENT, ACCOUNT, OTHER |
| urgency | VARCHAR(8) | Yes | CHECK IN LOW, HIGH |

The current support model belongs to a user. A customer may read their own messages; staff may read the wider queue.

### SUPPORT_TRIAGE_AUDITS

| Attribute | Type | Null? | Key / rule |
|---|---|---|---|
| id | BIGINT | No | PK, generated surrogate |
| support_message_id | BIGINT | No | UNIQUE FK → SUPPORT_MESSAGES.id, ON DELETE CASCADE |
| prompt_version | VARCHAR(128) | No | Prompt hash/version |
| model | VARCHAR(120) | No | Model identifier |
| sent_text | TEXT | No | Exact redacted text sent to the provider |
| raw_output | TEXT | Yes | Untrusted model output, never rendered as HTML |
| reason | VARCHAR(20) | Yes | CHECK IN timeout, budget, provider, not_json, invalid_values |
| in_tokens | INTEGER | No | CHECK >= 0 |
| out_tokens | INTEGER | No | CHECK >= 0 |
| cached | BOOLEAN | No | Whether cached |
| duration_ms | INTEGER | No | CHECK >= 0 |

**Cardinality:** one support message has zero or one current triage-audit record, matching the present `SupportMessage.triage?` shape. The audit is dependent on its message, so it is deleted with that message. If immutable audit history across multiple attempts becomes a requirement, remove the UNIQUE constraint and add attempt number/created_at rather than overwriting history.

### MEDIA_ASSETS

| Attribute | Type | Null? | Key / rule |
|---|---|---|---|
| id | BIGINT | No | PK, generated surrogate |
| storage_key | VARCHAR(512) | No | UNIQUE, location-independent object key |
| thumb_key | VARCHAR(512) | No | UNIQUE thumbnail key |
| original_name | VARCHAR(255) | No | Display label only; never a path |
| detected_type | VARCHAR(80) | No | Type detected from file bytes |
| content_type | VARCHAR(80) | No | Stored type, normally image/webp |
| size_bytes | BIGINT | No | CHECK > 0 |
| thumb_size_bytes | BIGINT | No | CHECK > 0 |
| created_at | TIMESTAMPTZ | No | UTC instant |

Restaurant/dish image links are optional one-to-one references to this table. Deleting the metadata row clears the relevant image FK with SET NULL; storage cleanup must remove the external object separately. The bytes are not stored in PostgreSQL.

## 3. Planned extension — PAYMENTS (not in current Module 4 implementation)

The Day 77 teaching ER example includes one order with zero or one payment. The current API records `paymentMethod` and an optional TeleBirr phone on the order, but the capstone explicitly excludes payment-provider settlement and a production financial ledger. This relation is therefore a **future extension**, not an implemented table.

| Attribute | Type | Null? | Key / rule |
|---|---|---|---|
| id | BIGINT | No | PK, generated surrogate |
| order_id | BIGINT | No | UNIQUE FK → ORDERS.id, ON DELETE RESTRICT |
| method | VARCHAR(12) | No | CHECK IN CASH, TELEBIRR |
| provider_reference | VARCHAR(160) | Yes | UNIQUE natural key when present; keep as text |
| amount_santim | BIGINT | No | CHECK >= 0 |
| currency | CHAR(3) | No | CHECK = ETB for current scope |
| status | VARCHAR(12) | No | CHECK IN PENDING, SETTLED, FAILED, REFUNDED |
| paid_at | TIMESTAMPTZ | Yes | UTC settlement time |

The provider reference is a string, never a JSON number. A unique `order_id` implements the teaching model’s 1:0..1 cardinality. If the product later needs multiple payment attempts or partial payments, the cardinality and key must be redesigned rather than quietly bypassed.

## 4. Foreign-key delete rules

| Parent → child | Rule | Reason |
|---|---|---|
| USERS → USER_ROLES | CASCADE | Roles have no meaning without their user. |
| RESTAURANTS → USERS.restaurant_id | RESTRICT | Do not remove a restaurant that is still assigned to a restaurant account. |
| RESTAURANTS → DISHES | RESTRICT | Prevent a restaurant deletion from destroying menu records or breaking order history. |
| RESTAURANTS → ORDERS | RESTRICT | Keep the restaurant identity for existing orders. |
| USERS → ORDERS.customer_user_id | RESTRICT | Preserve customer ownership and the audit trail for order history. Deactivate accounts instead of hard deleting them. |
| USERS → ORDERS.courier_user_id | RESTRICT | Preserve courier assignment history; unassign explicitly before any account removal. |
| ORDERS → ORDER_ITEMS | CASCADE | Order items are weak child rows and cannot survive their parent order. |
| DISHES → ORDER_ITEMS | RESTRICT | Do not delete a menu item still referenced by a historical order. |
| USERS → SUPPORT_MESSAGES | RESTRICT | Support records retain their owner/audit context. |
| SUPPORT_MESSAGES → SUPPORT_TRIAGE_AUDITS | CASCADE | The triage audit belongs to one support message. |
| MEDIA_ASSETS → RESTAURANTS.image_asset_id / DISHES.image_asset_id | SET NULL | The restaurant/dish remains valid if its image metadata is removed. Clean external storage separately. |
| ORDERS → PAYMENTS.order_id (planned) | RESTRICT | Do not delete an order with a financial record. |

## 5. Integrity constraints

- **Entity integrity:** every table has a non-null primary key. Surrogate IDs are generated and never reused.
- **Referential integrity:** all foreign keys point to existing parent rows; the delete rule is explicit.
- **Domain integrity:** check constraints restrict order states, roles, area names, payment methods, quantities, non-negative santim amounts and audit counters.
- **Uniqueness:** email, dish SKU, media storage keys and (when present) provider transaction references are unique.
- **Cross-row/domain rules:** a courier assignment must refer to a user with the courier role; a restaurant account’s restaurant ID must match its role; TELEBIRR requires a phone; an order’s dishes must belong to its restaurant; totals must reconcile to line snapshots plus delivery fee. These require transactional service logic or carefully designed database mechanisms; a row-local CHECK cannot validate arbitrary related rows.
- **NULL semantics:** `refresh_hash = NULL` means no current refresh token; optional courier assignment and optional image links are genuinely absent. NULL is not zero or an empty string.

## 6. ER cardinality in words

- A user places zero or more orders; each order has exactly one customer.
- A courier user may be assigned zero or more orders; each order has zero or one assigned courier.
- A restaurant has zero or more dishes; each dish belongs to exactly one restaurant.
- A restaurant receives zero or more orders; each order belongs to exactly one restaurant.
- An order contains one or more order items; every order item belongs to exactly one order.
- A dish can appear in zero or more order items; each order item refers to exactly one dish.
- A user owns zero or more support messages; every support message has exactly one owner.
- A support message has zero or one current triage audit; each audit belongs to exactly one support message.
- A restaurant and a dish each have zero or one image asset; an asset is linked to at most one restaurant or dish.
- **Planned only:** an order has zero or one payment record; a payment record belongs to exactly one order.

## 7. Transaction and ACID decision

Order creation is one database transaction:

1. Resolve the restaurant and verify it is open.
2. Resolve all selected dishes and verify they belong to that restaurant.
3. Calculate the delivery fee for the order area and snapshot it; calculate the total from line quantities and current menu prices plus that fee. Snapshot each line’s dish name and unit price.
4. Insert the order row.
5. Insert all order-item rows.
6. Commit once all database writes and constraints succeed.

If any insert fails, rollback leaves no partial order or orphan item rows. Do not call TeleBirr (or another external payment service) while holding this database transaction open. External side effects cannot be rolled back by PostgreSQL; use an explicit payment workflow, idempotency key and compensating/reconciliation process.

**Isolation choice:**
- PostgreSQL READ COMMITTED is the default for ordinary API requests.
- REPEATABLE READ is appropriate when a report needs one consistent snapshot across multiple reads.
- SERIALIZABLE is reserved for invariants that cannot be safely expressed with constraints/locking alone; callers must retry serialization failures.
- A report that reads the same order before and after a courier commits a status update can experience a non-repeatable read at READ COMMITTED. REPEATABLE READ keeps its transaction snapshot stable. A repeated range query that sees newly inserted matching rows is the phantom-read case.

## 8. CAP and database placement

CAP applies to distributed systems during a network partition; it is not a permanent “pick two” menu. Consistency in CAP means a read sees the latest write or an error; consistency in ACID means transactions preserve declared constraints.

The lecture’s high-level positioning for this module is:

| Store | Model | Addis Eats use |
|---|---|---|
| PostgreSQL | Relational; full ACID transaction support; CP when replicated in the course comparison | Orders, users, restaurants, menu and payment records that must balance |
| MongoDB | Document; ACID within a document and multi-document transactions available; tunable consistency/availability (course deck: CP by default) | Delivery events, courier telemetry and flexible logs |
| Neo4j | Graph; ACID; CP in the course’s cluster comparison | Routing, referrals and recommendation relationships |

The actual CAP behavior depends on deployment topology and consistency settings. Choose by the use-case guarantee, not by a slogan.

## 9. Migration notes for the next database day

The relational design is not yet implemented. Before the repositories are replaced:

- Add `placedAt` and `deliveryFeeSantim` to the order domain model and generate/calculate them on the server. The current in-memory service total excludes delivery fees; explicitly reconcile this behavior when moving to persistence.
- Add a stable SKU to persisted dishes if the Day 76 export key will be used; preserve current numeric dish IDs in the v1 API.
- Normalize accepted phone input to the Day 76 canonical +251 representation at the boundary.
- Convert expanded repeated dishes in the current in-memory `Order.dishes` representation into one `ORDER_ITEMS` row per distinct dish with a quantity.
- Preserve the order-time dish name and price.
- Move user roles from an array to `USER_ROLES` rows without changing authorization semantics.
- Use database constraints as a second layer; keep useful API validation and the existing five-field error envelope.
- Seed with stable unique keys and an idempotent upsert strategy. Do not rely on volatile auto-generated IDs matching the current in-memory seed order.
- Review numeric JSON serialization. PostgreSQL BIGINT can exceed JavaScript’s exact integer range; serialize IDs and provider references as strings at the API boundary if values can exceed 2^53−1.

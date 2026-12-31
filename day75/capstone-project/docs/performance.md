# Day 79 — Addis Eats query performance

## Status and measurement boundary

This is a code-review performance plan for the current Addis Eats schema. It is **not yet a measured PostgreSQL benchmark**.

The NestJS API in `day75/capstone-project` still uses in-memory repository implementations. For example, `OrdersService.findAll()` calls `repository.all()`, filters the returned array, then sorts and paginates it. No SQL is emitted by those services, so PostgreSQL cannot produce an `EXPLAIN ANALYZE` plan for the live API yet.

The Day 78 fixture contains only six orders. The Day 79 classroom exercise refers to `addis_eats_bulk.sql` (400,000 orders and 1.2 million order lines), but that dataset and the separate six-question handout were not included with the supplied materials. The three rows below are therefore the three highest-priority **scan-heavy query paths identified from the source**, not a measured ranking of the slowest endpoints.

Do not treat the values below as zero milliseconds or as a successful benchmark.

## Three query paths to benchmark

| API path | Current implementation / likely cost centre | Database index to test | Before | After |
|---|---|---|---:|---:|
| `GET /api/v1/orders` — customer history | Loads all orders, applies visibility and optional filters, sorts, then pages. The default sort is id ascending. | `orders_customer_history_idx` (courier requests use `orders_courier_history_idx`; staff active area filter can use `orders_active_area_feed_idx`). | Not measurable with in-memory repository | Pending PostgreSQL adapter |
| `GET /api/v1/restaurants/:restaurantId/orders` | Loads all orders, filters by restaurant and caller visibility, sorts, then pages. The default sort is id ascending. | `orders_restaurant_history_idx` | Not measurable with in-memory repository | Pending PostgreSQL adapter |
| `GET /api/v1/support-messages` — customer history | Loads all support messages, applies ownership/category/urgency filters, sorts by id descending, then pages. | `support_messages_customer_history_idx` (`support_messages_staff_filters_idx` is for staff category + urgency filtering). | Not measurable with in-memory repository | Pending PostgreSQL adapter |

The index definitions live in [`db/03_indexes.sql`](../db/03_indexes.sql). They target the Day 78 `addis_eats` schema and are ready for the database adapter planned after this exercise. The current API is not connected to them.

## Reproducible SQL to measure after PostgreSQL integration

Run these statements against a realistically sized local database. Replace the sample IDs with IDs that exist in the loaded dataset. Keep the SQL identical for the before and after runs.

### 1. Customer order history

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, restaurant_id, area, status, payment_method, total_santim, placed_at
FROM addis_eats.orders
WHERE customer_user_id = 1001
ORDER BY id ASC
LIMIT 20;
```

Target: `orders_customer_history_idx`.

### 2. Restaurant order history

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, customer_user_id, area, status, total_santim, placed_at
FROM addis_eats.orders
WHERE restaurant_id = 1
ORDER BY id ASC
LIMIT 20;
```

Target: `orders_restaurant_history_idx`.

### 3. Customer support-message history

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, message_text, created_at, triage_status, category, urgency
FROM addis_eats.support_messages
WHERE customer_user_id = 1001
ORDER BY id DESC
LIMIT 20;
```

Target: `support_messages_customer_history_idx`.

## Benchmark procedure

1. Load the schema and a representative dataset. The six-order Day 78 seed is useful for correctness, but too small to prove an index improves a query; PostgreSQL may correctly prefer a sequential scan.
2. Before applying `db/03_indexes.sql`, run `ANALYZE` on the target tables and save the complete `EXPLAIN (ANALYZE, BUFFERS)` output for each query above.
3. Apply the indexes and refresh planner statistics:

   ```bash
   psql -d addis_eats_dev -v ON_ERROR_STOP=1 -f day75/capstone-project/db/03_indexes.sql
   psql -d addis_eats_dev -c "ANALYZE addis_eats.orders; ANALYZE addis_eats.support_messages; ANALYZE addis_eats.dishes; ANALYZE addis_eats.restaurants;"
   ```

4. Run the exact same three queries again. Record execution time, shared buffer reads/hits, and the top plan node. Do not claim an improvement unless the repeated runs show it.
5. If the plan is unchanged and the index is not used on representative data, investigate selectivity and the plan first; drop an index that has no measured benefit rather than keeping it by default.

## Results log

| Query | Before (ms) | After (ms) | Plan change | Evidence |
|---|---:|---:|---|---|
| Customer order history | Pending | Pending | Pending | No PostgreSQL benchmark run yet |
| Restaurant order history | Pending | Pending | Pending | No PostgreSQL benchmark run yet |
| Customer support history | Pending | Pending | Pending | No PostgreSQL benchmark run yet |

## Index trade-offs and deliberate omissions

- The indexes begin with the columns used for equality filters and foreign-key lookups, then include the ordering key where that helps a real list endpoint.
- The primary keys and UNIQUE constraints already create indexes. The composite primary keys on `user_roles(user_id, role)` and `order_items(order_id, dish_id)` already support lookups by their leftmost columns; adding duplicate single-column indexes would add write cost without a clear benefit.
- The menu endpoint also supports sorting by price, but a second `(restaurant_id, price_santim)` index is deliberately deferred until measurement shows that sort is important enough to justify another index.
- Name search uses contains/substring matching. A normal B-tree does not solve a leading-wildcard search such as `LIKE '%wat%'`; a trigram index is a possible later change, not an unmeasured default.
- Each extra index consumes disk and must be maintained on inserts, updates and deletes. Keep only indexes that have a demonstrated workload benefit.
- This local exercise script uses ordinary `CREATE INDEX` statements in a transaction. On a busy production table, use `CREATE INDEX CONCURRENTLY` as a separate operation; PostgreSQL does not allow that form inside a transaction block.

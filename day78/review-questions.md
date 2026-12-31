# Day 78 — Review Questions

## Q1. Add a NOT NULL column to a table that already holds 12,000 orders

Use three steps:

~~~sql
ALTER TABLE orders ADD COLUMN contact_channel text;

UPDATE orders
SET contact_channel = 'legacy'
WHERE contact_channel IS NULL;

ALTER TABLE orders
ALTER COLUMN contact_channel SET NOT NULL;
~~~

The middle step must use a meaningful backfill rule for the real domain; 'legacy' is only an example label. Adding the column directly as NOT NULL without a default fails because the existing 12,000 rows would have no value. On a production-sized table, also plan the backfill and lock/scan impact.

## Q2. A restaurant is deleted. What happens to its menu items and orders?

The Day 77 model chooses ON DELETE RESTRICT for both dishes.restaurant_id and orders.restaurant_id. A restaurant cannot be physically deleted while menu items or historical orders reference it. This preserves purchase history and prevents a restaurant deletion from erasing records that have independent business value. In ordinary operation, close or archive the restaurant instead of hard-deleting it.

## Q3. Why put the phone rule in a database CHECK if the API already validates it?

The API gives the caller a fast and readable validation error, but it is not the only writer. Seed scripts, CSV imports, maintenance SQL, migrations and other services can write directly to PostgreSQL. A named CHECK ensures every write path must store the canonical phone form. The schema uses the pattern ^\+2519[0-9]{8}$; the API should normalize accepted local forms before persistence.

## Q4. COUNT(*) versus COUNT(customer_note)

COUNT(*) counts every row in the group. COUNT(customer_note) counts only rows where customer_note is not NULL. Treating the second count as an order count would undercount orders whose customer did not leave a note. Use COUNT(*) for total orders and COUNT(customer_note) for orders that actually have a note.

## Q5. A daily price import runs twice. What makes the second run harmless, and what is EXCLUDED?

Use the unique SKU as the conflict target:

~~~sql
INSERT INTO dishes (restaurant_id, sku, name, price_santim)
VALUES (1, 'doro-wat', 'Doro Wat', 34000)
ON CONFLICT (sku) DO UPDATE
SET name = EXCLUDED.name,
    price_santim = EXCLUDED.price_santim;
~~~

EXCLUDED is the row proposed by the INSERT that conflicted with a row already in the table. The statement updates only the fields owned by the import. If the import is incomplete, do not overwrite columns it did not supply.

## Q6. Why is page 500 slow, and what is the fix?

A deep OFFSET page makes PostgreSQL find and discard all earlier matching rows before returning the requested page. For a customer's order history, use keyset pagination with a stable unique ordering:

~~~sql
SELECT id, placed_at, status, total_santim
FROM orders
WHERE customer_user_id = $1
  AND (placed_at, id) < ($2, $3)
ORDER BY placed_at DESC, id DESC
LIMIT 20;
~~~

The client sends the last row's placed_at and id from the previous page as the cursor. The ID is the tie-breaker so two orders with the same timestamp still have a deterministic order. Day 79 adds the index that supports this access path.

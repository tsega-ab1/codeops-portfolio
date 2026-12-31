-- Day 78 · five read-only Addis Eats queries; amounts remain integer santim.
-- The instructor's separate five-query handout was not attached; these are self-contained questions.

SET search_path = addis_eats, public;

\echo 'Q1. Filter, sort and paginate recent active orders in Bole/Piassa.'
SELECT o.id, u.email AS customer_email, o.area, o.status, o.total_santim, o.placed_at
FROM orders AS o
JOIN users AS u ON u.id = o.customer_user_id
WHERE o.status IN ('PENDING', 'PREPARING', 'ON_THE_WAY')
  AND o.area IN ('Bole', 'Piassa')
  AND o.placed_at >= timestamptz '2026-12-20 00:00:00+00'
ORDER BY o.placed_at DESC, o.id DESC
LIMIT 10 OFFSET 0;

\echo 'Q2. Delivered order count and revenue by delivery area.'
SELECT area, count(*) AS delivered_order_count,
       sum(total_santim) AS revenue_santim,
       round(avg(total_santim))::bigint AS average_order_santim
FROM orders
WHERE status = 'DELIVERED'
GROUP BY area
HAVING sum(total_santim) > 0
ORDER BY revenue_santim DESC, area ASC;

\echo 'Q3. Rank dishes by quantity sold, excluding cancelled orders.'
SELECT d.sku, d.name, sum(oi.quantity) AS units_sold,
       sum(oi.line_total_santim) AS item_revenue_santim
FROM order_items AS oi
JOIN orders AS o ON o.id = oi.order_id
JOIN dishes AS d ON d.id = oi.dish_id
WHERE o.status <> 'CANCELLED'
GROUP BY d.id, d.sku, d.name
HAVING sum(oi.quantity) > 0
ORDER BY units_sold DESC, d.sku ASC
LIMIT 10;

\echo 'Q4. Compare COUNT(*) and COUNT(customer_note) by order status.'
SELECT status, count(*) AS all_orders,
       count(customer_note) AS orders_with_note,
       count(*) - count(customer_note) AS orders_without_note
FROM orders
GROUP BY status
ORDER BY status;

\echo 'Q5. Get the next page of Almaz order history using a keyset cursor.'
SELECT id, area, status, total_santim, placed_at
FROM orders
WHERE customer_user_id = (SELECT id FROM users WHERE email = 'almaz@example.test')
  AND (placed_at, id) < (timestamptz '2026-12-29 11:20:00+00', 1005)
ORDER BY placed_at DESC, id DESC
LIMIT 20;

# Day 79 — Review questions

Answers are based on the Day 79 lecture slides.

## Q1. A report lists every restaurant with its order count, but restaurants with no orders are missing. Name the fault and the one-word fix.

The query uses an `INNER JOIN`, which removes restaurants without a matching order. Change it to a **LEFT JOIN**. Use `COUNT(o.id)`, not `COUNT(*)`, so an unmatched restaurant returns zero.

## Q2. After joining order_items, the revenue per restaurant looks right but the order count is three times too high. Explain why, and give the correction.

The join creates one result row per order line. An order with three lines appears three times, so `COUNT(o.id)` counts it three times. Use **`COUNT(DISTINCT o.id)`** for the order count. Keep revenue aggregated from the line-level amount once per line.

## Q3. You added an index on orders(placed_at) and the query is still doing a sequential scan. Give three possible reasons.

Any three of these:
- The table is small, so a sequential scan is cheaper.
- The filter returns a large percentage of the rows, making random index lookups more expensive.
- A function or cast wraps the indexed column, so the ordinary index does not match the predicate.
- A composite index is being used without its leading column.
- Planner statistics are stale; run `ANALYZE` after a bulk load.
- The parameter or comparison type does not match the column type.

## Q4. An index on (area, placed_at) exists. Which of these two queries can use it — one filtering on area, or one filtering only on placed_at? Why?

The query filtering on **area** can use it. The query filtering only on `placed_at` cannot efficiently use that composite B-tree because it skips the leftmost column, `area`.

## Q5. Two requests both read stock as 1 and both set it to 0. Give two different ways to make that impossible, and say which you prefer.

1. Start a transaction, read the row with `SELECT ... FOR UPDATE`, then validate and update while holding the row lock.
2. Use one atomic guarded update: `UPDATE menu_items SET stock = stock - 1 WHERE sku = 'doro-wat' AND stock > 0`; accept the order only when one row was updated.

For a simple decrement, I prefer the **atomic guarded UPDATE** because the read and write happen in one statement. Use `FOR UPDATE` when the decision requires several reads or related writes while the row stays locked.

## Q6. A query takes four seconds and EXPLAIN ANALYZE reports Rows Removed by Filter: 398,412. What does that number tell you, and what do you do next?

PostgreSQL examined 398,412 rows and discarded them because they did not match the filter. On a large sequential scan this is a strong signal that the query is reading far more rows than it returns. Check the predicate and the plan, make the filter indexable (avoid wrapping the column in a function), add an index that matches the real filter/order pattern, refresh statistics with `ANALYZE`, and run `EXPLAIN ANALYZE` again.

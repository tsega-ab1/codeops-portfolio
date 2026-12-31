# Day 77 — Review Questions

## Q1. A table stores restaurant_name in every order row. Name the three anomalies and give an Addis Eats example.

- **Update anomaly:** Yod Abyssinia changes its phone number; every order row must be updated. Missing one row leaves two phone numbers. The lecture’s sample already has two spellings of the same restaurant name.
- **Insert anomaly:** a new restaurant cannot be recorded until it receives an order if the only table is `orders`.
- **Delete anomaly:** deleting the only order for Kategna also deletes the only stored copy of its phone and the fact that the restaurant exists.

All three arise from storing restaurant facts repeatedly in the orders relation.

## Q2. Candidate key versus primary key; why prefer a surrogate key?

A **candidate key** is any minimal set of attributes that uniquely identifies a row. A **primary key** is the one candidate key selected as the table’s official identifier. A surrogate key such as a generated restaurant ID stays stable when a real-world value such as a trade licence number changes or is reissued. Keep the natural key as UNIQUE where the business rule requires it.

## Q3. order_items has key (order_id, sku) and item_name. Which normal form does it break, and what is the fix?

It breaks **2NF** because `item_name` depends on `sku` alone, which is only part of the composite key. Move the current item name (and current menu price) to `menu_items(sku, item_name, current_unit_santim)`. Keep quantity and the price paid at order time on `order_items`, because those depend on the whole order-item key and preserve history.

## Q4. Give one correct case for duplicating a value and say what keeps the copy correct.

Keep `unit_santim_snapshot` on `order_items`. The price paid when the customer placed an order is a historical fact and must not change when the current menu price changes. Copy the price from the menu into the order-item row in the same order-creation transaction; never rewrite old snapshots during a menu-price update.

## Q5. State the two different C promises.

- **ACID Consistency:** a committed transaction leaves the database satisfying its declared constraints and invariants.
- **CAP Consistency:** during a partition, every read sees the most recent successful write or receives an error; a stale read is not returned as if it were current.

Same letter, different guarantee.

## Q6. A courier marks an order delivered while a report is running. Which anomaly could the report hit, and which level prevents it?

If the report reads the same order row twice and the courier’s update commits between those reads, the report can experience a **non-repeatable read** under READ COMMITTED. **REPEATABLE READ** keeps the report on one stable transaction snapshot in PostgreSQL. If the report instead repeats a range query and sees newly inserted matching rows, that is a **phantom read**; PostgreSQL REPEATABLE READ also prevents phantoms in its implementation. SERIALIZABLE provides the strongest isolation but can require retrying a transaction.

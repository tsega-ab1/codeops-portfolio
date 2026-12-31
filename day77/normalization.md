# Normalization — Addis Eats

## 1. Starting point: one flat order table

The lecture’s `orders_flat` example puts order, customer, restaurant and menu facts into one relation:

| order_id | customer_name | phone | restaurant | restaurant_phone | items | total |
|---:|---|---|---|---|---|---:|
| 4192 | Almaz Bekele | +251911234567 | Yod Abyssinia | +251114661647 | doro-wat x2, tibs x1 | 125500 |
| 4193 | Dawit Tesfaye | +251922334455 | Yod Abysinia | +251114661647 | kitfo x1 | 41000 |
| 4194 | Almaz Bekele | +251911234567 | Kategna | +251115503311 | shiro x2, tej x4 | 64000 |

This design repeats facts and combines multiple values in one field. It produces all three classic anomalies.

### Update anomaly

Yod Abyssinia changes its phone number. That phone is repeated in every order row, so every matching row must be updated. Missing one row leaves conflicting phone numbers. The example already shows a spelling contradiction: row 4193 says **Yod Abysinia**, while row 4192 says **Yod Abyssinia**.

### Insert anomaly

A new restaurant signs up but has not received an order. The flat table has no place to store the restaurant independently; a restaurant cannot be recorded until an order exists.

### Delete anomaly

Deleting order 4194 also deletes the only stored occurrence of Kategna’s phone and the fact that Kategna exists. It can also remove the only occurrence of the shiro/tej menu facts. One deletion destroys unrelated facts.

The cause is the same in all three cases: facts with different owners are stored together and repeated.

## 2. First normal form (1NF)

**Rule:** every cell contains one atomic value, each row has the same shape, and there are no repeating groups.

The `items` value must not remain a string such as `"doro-wat x2, tibs x1"`. Expand it to one row per order item. A suitable 1NF relation is:

`orders_items_1nf(order_id, customer_name, customer_phone, restaurant_name, restaurant_phone, placed_at, status, sku, item_name, quantity, current_unit_santim, paid_unit_santim, total_santim)`

Candidate key: `(order_id, sku)`, assuming one consolidated line per SKU in an order.

Example rows:

| order_id | sku | item_name | quantity | current_unit_santim | paid_unit_santim |
|---:|---|---|---:|---:|---:|
| 4192 | doro-wat | Doro Wat | 2 | 32000 | 32000 |
| 4192 | tibs | Tibs | 1 | 28500 | 28500 |
| 4193 | kitfo | Kitfo | 1 | 41000 | 41000 |
| 4194 | shiro | Shiro | 2 | 18000 | 18000 |
| 4194 | tej | Tej | 4 | 7000 | 7000 |

The repeating group is gone. However, order-level attributes repeat on every item row, and item facts repeat across orders.

## 3. Second normal form (2NF)

**Rule:** the relation is in 1NF, and every non-key attribute depends on the whole candidate key—not only part of a composite key.

In the 1NF relation, `item_name` and the current menu price depend on `sku` alone, not on the whole pair `(order_id, sku)`. Customer, restaurant and order facts depend on `order_id` alone.

Split the facts into:

- `orders_2nf(order_id PK, customer_name, customer_phone, restaurant_name, restaurant_phone, placed_at, status, delivery_fee_santim, total_santim)`
- `menu_items(sku PK, item_name, current_unit_santim)`
- `order_items(order_id FK, sku FK, quantity, paid_unit_santim, PK(order_id, sku))`

The order-item price paid is deliberately retained on the order line. It is the historical transaction price and may differ from today’s menu price. It is not a copy of the current price: it records a different fact.

## 4. Third normal form (3NF)

**Rule:** the relation is in 2NF, and non-key attributes do not depend on another non-key attribute (no transitive dependency).

The remaining flat order relation still repeats customer and restaurant attributes. In particular, `order_id → restaurant_id → restaurant_name, restaurant_phone`. Move restaurant facts to the restaurant relation. Move customer identity facts to the customer/user relation.

The normalized conceptual relation set is:

1. `users(id PK, email UNIQUE, ...)` — application identity; customer/courier/staff/restaurant roles are modelled separately.
2. `user_roles(user_id PK/FK, role PK)` — one row per role held by a user.
3. `restaurants(id PK, name, area, is_open, ...)`
4. `dishes(id PK, restaurant_id FK, sku UNIQUE, name, current_price_santim, ...)`
5. `orders(id PK, customer_user_id FK, restaurant_id FK, courier_user_id FK NULL, placed_at, status, area, delivery_fee_santim, total_santim, ...)`
6. `order_items(order_id PK/FK, dish_id PK/FK, quantity, dish_name_snapshot, unit_santim_snapshot)`

The complete relation catalogue, nullability, domains, delete rules, support tables and the planned payment extension are in [schema-design.md](./schema-design.md).

## 5. Addis Eats-specific interpretation

The normalized design follows the actual Day 75 API instead of blindly copying the lecture’s illustrative `customers` table:

- The application has one `User` entity with role membership; it does not currently have a separate `Customer` class/table.
- The order carries `customerId` from the authenticated user. The customer name supplied for the order is a snapshot because the current `User` type has email, password hash, roles and refresh hash, but no profile-name field.
- `area` is the order’s delivery area, not a permanent customer attribute.
- The TeleBirr phone is an optional payment contact on the order, not a verified profile phone on the user.
- The current `Dish` type has a numeric ID and no SKU property. A stable unique SKU is proposed as a persistence/export key to connect the Day 76 data pack; adding it is a migration decision, not an existing API fact.
- The current `Order` type does not store `placedAt`; the persistent model adds a UTC timestamp.

## 6. Deliberate exceptions to 3NF

Normalization is the starting point, not a command to erase historical facts.

| Retained value | Why it is retained | How it stays correct |
|---|---|---|
| `order_items.unit_santim_snapshot` | The price paid at purchase time is not the current menu price. | Copy the current price into the order line during the same order-creation transaction. Never rewrite old lines when a dish price changes. |
| `order_items.dish_name_snapshot` | The purchased label must remain meaningful if the menu item is renamed. | Copy the displayed dish name when the order is priced. |
| `orders.customer_name_snapshot` | The name entered for that order is a historical display fact; the current User record has no profile name. | Set it from the validated request at order creation; do not use it as the user’s identity key. |
| `orders.delivery_fee_santim` and `orders.total_santim` | The delivery fee and total represent the price agreed at order time, even if the fee schedule changes later. | Snapshot the fee and calculate total from order-line snapshots plus that fee inside the transaction; never accept the total from the client. Note: the current Day 75 service total excludes a separate delivery fee, so adding this snapshot is an explicit migration change. |
| `orders.area` | The delivery area can vary by order and is a snapshot of where that order is delivered. | Capture the canonical area from the validated request. |

These are explicit snapshots/aggregates, not accidental copies of mutable restaurant or menu facts.

## 7. BCNF awareness

Boyce-Codd Normal Form is stricter than 3NF: every determinant must be a candidate key. It matters when overlapping composite candidate keys exist. No special BCNF decomposition is required for the current proposed Addis Eats core relations; the design target is 3NF as the lecture recommends.

## 8. Separate courier-payout exercise — pending source data

The Day 77 in-class task asks for anomalies tied to specific rows in a 40-row `courier_payouts.csv`. That CSV was not included in the uploaded lecture and was not found in the connected portfolio repository during this pass. Without its actual columns and rows, it is not possible to truthfully identify the requested row-specific insert, update and delete anomalies or derive the courier-payout keys.

Do not substitute the Addis Eats order example above and label it the courier-payout exercise. The pending input is the instructor’s original `courier_payouts.csv`; once present, this section can be extended with the exact 1NF, 2NF, 3NF relations, PK/FK marks, crow’s-foot diagram and delete-rule rationale.

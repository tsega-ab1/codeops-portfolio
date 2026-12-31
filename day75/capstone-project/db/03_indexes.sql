-- Day 79 · Query-driven indexes for the Day 78 Addis Eats schema.
-- Prerequisite: day78/db/01_schema.sql has been applied to addis_eats_dev.
-- Run locally after the seed. The comments name the query/relationship each index serves.
-- This file uses a normal transaction for the local exercise; on a busy production table,
-- create indexes with CREATE INDEX CONCURRENTLY in separate, non-transactional statements.

SET search_path = addis_eats, public;

BEGIN;

-- Supports GET /api/v1/restaurants/:restaurantId/dishes ordered by dish name.
-- Also covers the dishes.restaurant_id foreign-key lookup through its leftmost column.
CREATE INDEX IF NOT EXISTS dishes_restaurant_name_idx
  ON dishes (restaurant_id, name, id);

-- Supports a customer's GET /api/v1/orders history using the API's default id ordering.
-- The leading customer_user_id also supports the orders.customer_user_id foreign key.
CREATE INDEX IF NOT EXISTS orders_customer_history_idx
  ON orders (customer_user_id, id);

-- Supports a courier's assigned-order list using the API's default id ordering.
-- Every non-NULL courier assignment is indexed; the leading key also supports its foreign key.
CREATE INDEX IF NOT EXISTS orders_courier_history_idx
  ON orders (courier_user_id, id)
  WHERE courier_user_id IS NOT NULL;

-- Supports GET /api/v1/restaurants/:restaurantId/orders using the default id ordering.
-- The leading restaurant_id also supports the orders.restaurant_id foreign key.
CREATE INDEX IF NOT EXISTS orders_restaurant_history_idx
  ON orders (restaurant_id, id);

-- Supports the staff active-order list when filtered to one delivery area and active statuses.
-- The partial predicate keeps delivered/cancelled rows out of this operational index.
CREATE INDEX IF NOT EXISTS orders_active_area_feed_idx
  ON orders (area, id)
  WHERE status IN ('PENDING', 'PREPARING', 'ON_THE_WAY');

-- Supports dish-sales joins/aggregations and the reverse lookup for the order_items.dish_id FK.
-- The existing order_items primary key already starts with order_id, so no duplicate order_id index is needed.
CREATE INDEX IF NOT EXISTS order_items_dish_id_idx
  ON order_items (dish_id);

-- Supports a customer's GET /api/v1/support-messages history, newest first.
-- The leading customer_user_id also supports the support_messages.customer_user_id foreign key.
CREATE INDEX IF NOT EXISTS support_messages_customer_history_idx
  ON support_messages (customer_user_id, id DESC);

-- Supports the staff support queue when both category and urgency are supplied.
-- Category-only filtering can also use the leftmost prefix; urgency-only is not covered.
CREATE INDEX IF NOT EXISTS support_messages_staff_filters_idx
  ON support_messages (category, urgency, id DESC);

-- Supports the public restaurant list when area and open/closed filters are supplied,
-- while keeping the default name ordering available from the same B-tree.
CREATE INDEX IF NOT EXISTS restaurants_area_open_name_idx
  ON restaurants (area, is_open, name, id);

-- Supports lookups of restaurant-linked user accounts and the users.restaurant_id FK.
-- NULL restaurant_id values (customers/couriers/staff) do not occupy index entries.
CREATE INDEX IF NOT EXISTS users_restaurant_id_idx
  ON users (restaurant_id)
  WHERE restaurant_id IS NOT NULL;

COMMIT;

-- Existing indexes you should NOT duplicate:
-- * Every primary key already has a unique B-tree index.
-- * UNIQUE(email), UNIQUE(dishes.sku), UNIQUE(image_asset_id), and
--   UNIQUE(support_triage_audits.support_message_id) already have indexes.
-- * user_roles(user_id, role) and order_items(order_id, dish_id) primary keys
--   support lookups by their leftmost column.
-- * B-tree is not suitable for the API's contains/substring name search (e.g. '%wat%').
--   Consider pg_trgm only after measuring that search as a real bottleneck.

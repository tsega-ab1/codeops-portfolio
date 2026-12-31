-- Day 78 · repeatable Addis Eats local seed
-- Fixed IDs make the teaching dataset predictable. This is fixture-only:
-- application INSERTs should omit ID and let IDENTITY generate it.

SET search_path = addis_eats, public;
BEGIN;

INSERT INTO restaurants (id, name, area, is_open)
OVERRIDING SYSTEM VALUE
VALUES
  (1, 'Yod Abyssinia', 'Bole', true),
  (2, 'Kategna', 'Bole', true),
  (3, 'Dashen Traditional', 'Piassa', true)
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name, area = EXCLUDED.area, is_open = EXCLUDED.is_open;

-- Argon2id fixture hash. The original password is not presented as an account credential.
INSERT INTO users (id, email, password_hash)
OVERRIDING SYSTEM VALUE
VALUES
  (1, 'almaz@example.test', '$argon2id$v=19$m=19456,t=2,p=1$U1A5nYvIsvkko3mKqFNdHQ$aoj/Y1I7UBW+Qz/CELpga0PuLDTJ28jYTnk6wH80GO4'),
  (2, 'dawit@example.test', '$argon2id$v=19$m=19456,t=2,p=1$U1A5nYvIsvkko3mKqFNdHQ$aoj/Y1I7UBW+Qz/CELpga0PuLDTJ28jYTnk6wH80GO4'),
  (3, 'selam@example.test', '$argon2id$v=19$m=19456,t=2,p=1$U1A5nYvIsvkko3mKqFNdHQ$aoj/Y1I7UBW+Qz/CELpga0PuLDTJ28jYTnk6wH80GO4'),
  (4, 'marta@example.test', '$argon2id$v=19$m=19456,t=2,p=1$U1A5nYvIsvkko3mKqFNdHQ$aoj/Y1I7UBW+Qz/CELpga0PuLDTJ28jYTnk6wH80GO4')
ON CONFLICT (id) DO UPDATE
SET email = EXCLUDED.email, password_hash = EXCLUDED.password_hash;

INSERT INTO user_roles (user_id, role)
VALUES (1, 'customer'), (2, 'customer'), (3, 'customer'), (4, 'customer')
ON CONFLICT (user_id, role) DO NOTHING;

INSERT INTO dishes (id, restaurant_id, sku, name, price_santim)
OVERRIDING SYSTEM VALUE
VALUES
  (1, 1, 'doro-wat', 'Doro Wat', 32000),
  (2, 1, 'kitfo', 'Kitfo', 35000),
  (3, 1, 'awaze-tibs', 'Awaze Tibs', 29000),
  (4, 2, 'shiro', 'Shiro', 18000),
  (5, 2, 'tibs-special', 'Tibs Special', 28500),
  (6, 2, 'gomen-besiga', 'Gomen be Siga', 26000),
  (7, 3, 'kikil', 'Kikil', 26000),
  (8, 3, 'dulet', 'Dulet', 24000),
  (9, 3, 'firfir', 'Firfir', 19000)
ON CONFLICT (id) DO UPDATE
SET restaurant_id = EXCLUDED.restaurant_id, sku = EXCLUDED.sku,
    name = EXCLUDED.name, price_santim = EXCLUDED.price_santim;

-- Example of an idempotent daily SKU price import:
-- INSERT INTO dishes (restaurant_id, sku, name, price_santim)
-- VALUES (1, 'doro-wat', 'Doro Wat', 34000)
-- ON CONFLICT (sku) DO UPDATE
-- SET name = EXCLUDED.name, price_santim = EXCLUDED.price_santim;

INSERT INTO orders (
  id, customer_user_id, restaurant_id, customer_name_snapshot,
  area, status, payment_method, telebirr_phone,
  delivery_fee_santim, total_santim, customer_note, placed_at
)
OVERRIDING SYSTEM VALUE
VALUES
  (1001, 1, 1, 'Almaz Bekele', 'Bole', 'PREPARING', 'CASH', NULL, 4000, 103000, 'Call on arrival', '2026-12-25T08:10:00Z'),
  (1002, 2, 2, 'Dawit Tesfaye', 'Piassa', 'PENDING', 'TELEBIRR', '+251911111111', 6000, 81000, NULL, '2026-12-28T09:35:00Z'),
  (1003, 3, 3, 'Selam Haile', 'Kazanchis', 'DELIVERED', 'CASH', NULL, 6000, 56000, 'Leave at reception', '2026-12-27T11:15:00Z'),
  (1004, 1, 1, 'Almaz Bekele', 'Bole', 'ON_THE_WAY', 'TELEBIRR', '+251922333333', 4000, 94000, NULL, '2026-12-29T10:05:00Z'),
  (1005, 1, 2, 'Almaz Bekele', 'Piassa', 'CANCELLED', 'CASH', NULL, 6000, 58000, 'Cancelled by customer', '2026-12-29T11:20:00Z'),
  (1006, 2, 3, 'Dawit Tesfaye', 'Kazanchis', 'DELIVERED', 'CASH', NULL, 6000, 44000, NULL, '2026-12-30T07:45:00Z')
ON CONFLICT (id) DO UPDATE
SET customer_user_id = EXCLUDED.customer_user_id,
    restaurant_id = EXCLUDED.restaurant_id,
    customer_name_snapshot = EXCLUDED.customer_name_snapshot,
    area = EXCLUDED.area, status = EXCLUDED.status,
    payment_method = EXCLUDED.payment_method,
    telebirr_phone = EXCLUDED.telebirr_phone,
    delivery_fee_santim = EXCLUDED.delivery_fee_santim,
    total_santim = EXCLUDED.total_santim,
    customer_note = EXCLUDED.customer_note,
    placed_at = EXCLUDED.placed_at;

INSERT INTO order_items (order_id, dish_id, quantity, dish_name_snapshot, unit_santim_snapshot)
VALUES
  (1001, 1, 2, 'Doro Wat', 32000),
  (1001, 2, 1, 'Kitfo', 35000),
  (1002, 4, 1, 'Shiro', 18000),
  (1002, 5, 2, 'Tibs Special', 28500),
  (1003, 7, 1, 'Kikil', 26000),
  (1003, 8, 1, 'Dulet', 24000),
  (1004, 1, 1, 'Doro Wat', 32000),
  (1004, 3, 2, 'Awaze Tibs', 29000),
  (1005, 6, 2, 'Gomen be Siga', 26000),
  (1006, 9, 2, 'Firfir', 19000)
ON CONFLICT (order_id, dish_id) DO UPDATE
SET quantity = EXCLUDED.quantity,
    dish_name_snapshot = EXCLUDED.dish_name_snapshot,
    unit_santim_snapshot = EXCLUDED.unit_santim_snapshot;

INSERT INTO support_messages (id, customer_user_id, message_text, created_at, triage_status, category, urgency)
OVERRIDING SYSTEM VALUE
VALUES
  (1, 2, 'The delivery status has not changed since the restaurant accepted my order.', '2026-12-28T10:00:00Z', 'CLASSIFIED', 'DELIVERY_FAILURE', 'LOW'),
  (2, 3, 'The food arrived colder than expected.', '2026-12-27T12:00:00Z', 'PENDING', NULL, NULL)
ON CONFLICT (id) DO UPDATE
SET customer_user_id = EXCLUDED.customer_user_id,
    message_text = EXCLUDED.message_text, created_at = EXCLUDED.created_at,
    triage_status = EXCLUDED.triage_status, category = EXCLUDED.category,
    urgency = EXCLUDED.urgency;

INSERT INTO support_triage_audits (
  id, support_message_id, prompt_version, model, sent_text,
  raw_output, reason, in_tokens, out_tokens, cached, duration_ms
)
OVERRIDING SYSTEM VALUE
VALUES (
  1, 1, 'triage-prompt-v1', 'fixture-model',
  'The delivery status has not changed since the restaurant accepted my order.',
  '{"category":"DELIVERY_FAILURE","urgency":"LOW"}',
  NULL, 24, 8, false, 115
)
ON CONFLICT (id) DO UPDATE
SET support_message_id = EXCLUDED.support_message_id,
    prompt_version = EXCLUDED.prompt_version, model = EXCLUDED.model,
    sent_text = EXCLUDED.sent_text, raw_output = EXCLUDED.raw_output,
    reason = EXCLUDED.reason, in_tokens = EXCLUDED.in_tokens,
    out_tokens = EXCLUDED.out_tokens, cached = EXCLUDED.cached,
    duration_ms = EXCLUDED.duration_ms;

-- Advance identity sequences after loading fixed fixture IDs.
SELECT setval(pg_get_serial_sequence('addis_eats.restaurants', 'id'),
              (SELECT COALESCE(MAX(id), 1) FROM restaurants),
              EXISTS (SELECT 1 FROM restaurants));
SELECT setval(pg_get_serial_sequence('addis_eats.users', 'id'),
              (SELECT COALESCE(MAX(id), 1) FROM users),
              EXISTS (SELECT 1 FROM users));
SELECT setval(pg_get_serial_sequence('addis_eats.dishes', 'id'),
              (SELECT COALESCE(MAX(id), 1) FROM dishes),
              EXISTS (SELECT 1 FROM dishes));
SELECT setval(pg_get_serial_sequence('addis_eats.orders', 'id'),
              (SELECT COALESCE(MAX(id), 1) FROM orders),
              EXISTS (SELECT 1 FROM orders));
SELECT setval(pg_get_serial_sequence('addis_eats.support_messages', 'id'),
              (SELECT COALESCE(MAX(id), 1) FROM support_messages),
              EXISTS (SELECT 1 FROM support_messages));
SELECT setval(pg_get_serial_sequence('addis_eats.support_triage_audits', 'id'),
              (SELECT COALESCE(MAX(id), 1) FROM support_triage_audits),
              EXISTS (SELECT 1 FROM support_triage_audits));

COMMIT;
-- Expected: 3 restaurants, 9 dishes, 4 users, 6 orders, 10 order lines.

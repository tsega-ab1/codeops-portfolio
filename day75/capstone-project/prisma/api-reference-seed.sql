-- Align the reference database with the four-restaurant/eight-dish Module 4 API fixtures.
-- Day 78's original classroom seed remains unchanged; this extra capstone fixture makes the
-- API's restaurantId/dishId pairs refer to matching persistent rows.
-- Safe to run more than once. Existing order-item snapshots remain unchanged.

SET search_path = addis_eats, public;
BEGIN;

UPDATE restaurants
SET name = 'Habesha 2000', area = 'Kazanchis', is_open = false
WHERE id = 3;

INSERT INTO restaurants (id, name, area, is_open)
OVERRIDING SYSTEM VALUE
VALUES (4, 'Dashen Traditional', 'Piassa', true)
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name, area = EXCLUDED.area, is_open = EXCLUDED.is_open;

-- Free the source SKU values before assigning the Module 4 fixture SKUs.
UPDATE dishes SET sku = 'day80-tibs-temp' WHERE id = 4;
UPDATE dishes SET sku = 'special-firfir' WHERE id = 9;

-- Preserve the Module 4 dish IDs while matching its four menu fixtures.
UPDATE dishes SET restaurant_id = 1, sku = 'doro-wat', name = 'Doro Wat', price_santim = 32000 WHERE id = 1;
UPDATE dishes SET restaurant_id = 1, sku = 'kitfo', name = 'Kitfo', price_santim = 35000 WHERE id = 2;
UPDATE dishes SET restaurant_id = 2, sku = 'shiro', name = 'Shiro', price_santim = 18000 WHERE id = 3;
UPDATE dishes SET restaurant_id = 2, sku = 'tibs', name = 'Tibs', price_santim = 29000 WHERE id = 4;
UPDATE dishes SET restaurant_id = 3, sku = 'firfir', name = 'Firfir', price_santim = 22000 WHERE id = 5;
UPDATE dishes SET restaurant_id = 3, sku = 'gored-gored', name = 'Gored Gored', price_santim = 36000 WHERE id = 6;
UPDATE dishes SET restaurant_id = 4, sku = 'kikil', name = 'Kikil', price_santim = 26000 WHERE id = 7;
UPDATE dishes SET restaurant_id = 4, sku = 'dulet', name = 'Dulet', price_santim = 24000 WHERE id = 8;

-- Day 78 order 1006 references dish 9. Keep its menu identity distinct from API dish 5.
UPDATE dishes
SET restaurant_id = 3, name = 'Special Firfir', price_santim = 19000
WHERE id = 9;

SELECT setval(
  pg_get_serial_sequence('addis_eats.restaurants', 'id'),
  (SELECT COALESCE(MAX(id), 1) FROM addis_eats.restaurants),
  EXISTS (SELECT 1 FROM addis_eats.restaurants)
);

COMMIT;

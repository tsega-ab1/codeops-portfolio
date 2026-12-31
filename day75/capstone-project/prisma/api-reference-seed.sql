-- Add the fourth restaurant used by the existing Module 4 in-memory demo.
-- Day 78's classroom fixture has three restaurants; the API capstone exposes four.
-- Safe to run more than once. It only inserts the missing reference row and advances the ID sequence.

SET search_path = addis_eats, public;

INSERT INTO restaurants (id, name, area, is_open)
OVERRIDING SYSTEM VALUE
VALUES (4, 'Dashen Traditional', 'Piassa', true)
ON CONFLICT (id) DO NOTHING;

SELECT setval(
  pg_get_serial_sequence('addis_eats.restaurants', 'id'),
  (SELECT COALESCE(MAX(id), 1) FROM addis_eats.restaurants),
  EXISTS (SELECT 1 FROM addis_eats.restaurants)
);

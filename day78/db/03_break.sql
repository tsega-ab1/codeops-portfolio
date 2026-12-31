-- Day 78 · five intentional constraint violations
-- Run only against the local teaching database after 01_schema.sql and 02_seed.sql.
-- Do not use -v ON_ERROR_STOP=1: each error is expected and rolled back to a savepoint.

SET search_path = addis_eats, public;
\set ON_ERROR_STOP off
BEGIN;

\echo '1/5 duplicate primary key: orders_pkey, expected SQLSTATE 23505'
SAVEPOINT probe_pk;
INSERT INTO orders (id, customer_user_id, restaurant_id, customer_name_snapshot, area, status, payment_method, delivery_fee_santim, total_santim)
OVERRIDING SYSTEM VALUE
VALUES (1001, 1, 1, 'Duplicate order probe', 'Bole', 'PENDING', 'CASH', 0, 1000);
\errverbose
ROLLBACK TO SAVEPOINT probe_pk;

\echo '2/5 duplicate unique email: users_email_unique, expected SQLSTATE 23505'
SAVEPOINT probe_unique;
INSERT INTO users (id, email, password_hash)
OVERRIDING SYSTEM VALUE
VALUES (9001, 'almaz@example.test', 'duplicate-email-probe');
\errverbose
ROLLBACK TO SAVEPOINT probe_unique;

\echo '3/5 missing restaurant FK: dishes_restaurant_fk, expected SQLSTATE 23503'
SAVEPOINT probe_fk;
INSERT INTO dishes (restaurant_id, sku, name, price_santim)
VALUES (99999, 'bad-restaurant-ref', 'Missing restaurant probe', 1000);
\errverbose
ROLLBACK TO SAVEPOINT probe_fk;

\echo '4/5 NULL email: users.email NOT NULL, expected SQLSTATE 23502'
SAVEPOINT probe_not_null;
INSERT INTO users (id, email, password_hash)
OVERRIDING SYSTEM VALUE
VALUES (9002, NULL, 'null-email-probe');
\errverbose
ROLLBACK TO SAVEPOINT probe_not_null;

\echo '5/5 invalid area: orders_area_valid, expected SQLSTATE 23514'
SAVEPOINT probe_check;
INSERT INTO orders (customer_user_id, restaurant_id, customer_name_snapshot, area, status, payment_method, delivery_fee_santim, total_santim)
VALUES (1, 1, 'Invalid area probe', 'Bolle', 'PENDING', 'CASH', 0, 1000);
\errverbose
ROLLBACK TO SAVEPOINT probe_check;

ROLLBACK;
\echo 'Five probes attempted; all test writes rolled back.'

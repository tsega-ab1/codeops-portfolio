# Day 78 — Deliberate Constraint Violations

Run db/03_break.sql only against the local database after the schema and seed have loaded. Each failing INSERT is isolated by a savepoint and rolled back, so later probes can run and no test rows remain.

| Probe | Broken rule | PostgreSQL SQLSTATE | Constraint / diagnostic | Lecture HTTP mapping |
|---|---|---:|---|---:|
| 1 | Duplicate orders.id = 1001 | 23505 | orders_pkey | 409 Conflict |
| 2 | Duplicate users.email | 23505 | users_email_unique | 409 Conflict |
| 3 | Dish references missing restaurant 99999 | 23503 | dishes_restaurant_fk | 422 Unprocessable Entity |
| 4 | users.email is NULL | 23502 | Diagnostic identifies column email on users; PostgreSQL 16 does not give NOT NULL a user-defined constraint name | 422 Unprocessable Entity |
| 5 | Invalid area Bolle | 23514 | orders_area_valid | 422 Unprocessable Entity |

## Why the NOT NULL probe has no named constraint

In PostgreSQL 16, NOT NULL is a column constraint and cannot be assigned a user-defined name; the 23502 error identifies the table and column instead. The other four probes use named primary-key, unique, foreign-key and CHECK constraints. See the [PostgreSQL 16 constraint documentation](https://www.postgresql.org/docs/16/ddl-constraints.html#DDL-CONSTRAINTS-NOT-NULL).

## HTTP mapping compatibility

The table records the Day 78 teaching mapping: 23505 → 409; 23503, 23514 and 23502 → 422. This mapping is not yet wired into the Day 75 NestJS API. Its current v1 five-field error envelope remains unchanged. Day 80 is the planned integration point: map driver SQLSTATE plus constraint/column metadata without parsing PostgreSQL human-readable error text.

## Expected result

- Each probe fails with the SQLSTATE shown above.
- psql's \errverbose displays the verbose server diagnostic after each failure.
- Each failed statement is followed by ROLLBACK TO SAVEPOINT.
- The final ROLLBACK leaves the seed unchanged.

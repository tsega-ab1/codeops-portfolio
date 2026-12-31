# Day 78 — PostgreSQL Schema & SQL

**Module 5 · Addis Eats · PostgreSQL 16**

## Deliverables

| File | Purpose |
|---|---|
| db/01_schema.sql | Nine relations for the Day 77 domain; named keys, CHECKs and updated_at triggers |
| db/02_seed.sql | Three restaurants, nine dishes, four customer users, six orders, ten order lines and support examples |
| db/03_break.sql | Five isolated intentional constraint violations |
| db/04_queries.sql | Five read-only filtering, aggregate, NULL and keyset-pagination queries |
| db/violations.md | SQLSTATE, constraint/column diagnostics and course HTTP mapping |

## Database creation and loading — two commands

Run these from the repository root. PostgreSQL 16 must be installed and your local user must be allowed to create a database.

**Command 1 — create a UTF-8 database with an Amharic ICU locale and load the schema:**

~~~bash
createdb -E UTF8 --template=template0 --locale-provider=icu --icu-locale=am-ET addis_eats_dev && \
psql -d addis_eats_dev -v ON_ERROR_STOP=1 -f day78/db/01_schema.sql
~~~

**Command 2 — load the repeatable seed:**

~~~bash
psql -d addis_eats_dev -v ON_ERROR_STOP=1 -f day78/db/02_seed.sql
~~~

If your PostgreSQL build does not include ICU, use createdb -E UTF8 addis_eats_dev for the first part and retain UTF-8; the default collation will depend on the host installation.

## Inspect and run

~~~bash
psql -d addis_eats_dev
~~~

Inside psql:

~~~sql
\dt addis_eats.*
\d+ addis_eats.orders
\d+ addis_eats.order_items
SELECT count(*) FROM addis_eats.restaurants;
SELECT count(*) FROM addis_eats.dishes;
SELECT count(*) FROM addis_eats.orders;
\q
~~~

Run the five intentional failures without ON_ERROR_STOP=1, because expected errors are followed by savepoint rollbacks:

~~~bash
psql -d addis_eats_dev -f day78/db/03_break.sql
~~~

Run the read-only query set:

~~~bash
psql -d addis_eats_dev -v ON_ERROR_STOP=1 -f day78/db/04_queries.sql
~~~

## Lecture review questions

See [review-questions.md](./review-questions.md) for answers to the six questions on the Day 78 review slide.

## Data model

The nine relations are media_assets, restaurants, users, user_roles, dishes, orders, order_items, support_messages and support_triage_audits. The six core business relations are supplemented by roles, image metadata and AI-triage audit tables. Payment settlement remains outside the current capstone scope.

The API continues to use numeric IDs. sku is a unique database/export key, not a replacement for public dish IDs. All money is integer santim and all instants use timestamptz. Orders store a delivery-fee snapshot and purchase-time dish-name/price snapshots.

## Scope and runtime notes

- 01_schema.sql uses IF NOT EXISTS and contains no DROP TABLE. It can be run again against the same freshly-created schema without dropping data, but it is not a migration tool and does not repair differently-shaped tables.
- The seed uses explicit IDs only for deterministic fixtures, then advances identity sequences. Application inserts should omit IDs.
- 03_break.sql is intentionally invalid and should only be run against the local teaching database.
- I could not execute psql in the connected GitHub environment. Pull these files and run them against the supplied local PostgreSQL 16 instance before marking runtime verification complete.
- The instructor's addis_eats_sample.csv (40 menu rows, two deliberately bad) and the separate five-query handout were not attached to the slide upload or found in the connected repository. This nine-dish seed and five-query set are self-contained fixtures, not a claim that the missing instructor data was loaded.
- The six additional reading-sheet exercises remain pending the instructor's CodeOps_M5_D78_Reading_Sheet_PostgreSQL_Schema_SQL.docx.

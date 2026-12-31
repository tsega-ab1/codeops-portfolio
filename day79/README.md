# Day 79 — PostgreSQL Advanced

## What this day covers

Joins, deliberate indexing, transactions and row locks, isolation levels, deadlocks, and query-plan analysis with `EXPLAIN ANALYZE`.

## Repository work

- [Review question answers](./review-questions.md)
- [Capstone indexes](../day75/capstone-project/db/03_indexes.sql)
- [Capstone performance notes](../day75/capstone-project/docs/performance.md)

The index file targets the Day 78 `addis_eats` schema, not a separate generic six-table schema. It includes comments identifying the query served by each index and avoids duplicating indexes already supplied by primary keys and UNIQUE constraints.

## Classroom exercise status

The slide deck requires `05_queries.sql`, `06_indexes.sql`, and measured before/after plans against the 400,000-order / 1.2-million-line `addis_eats_bulk.sql` dataset, plus the six plain-English questions from the separate handout. Those supporting files were not included with the supplied material. The Day 78 schema and six-order seed are not a substitute for that large dataset, so this repository does not claim the classroom performance exercise has been measured or completed.

## Important measurement limitation

The current NestJS capstone still uses in-memory repositories. The Day 79 index DDL is prepared for the PostgreSQL schema, but the running API does not execute it yet. The performance report records the three highest-priority scan-heavy code paths and provides repeatable SQL benchmarks; execution times and plan changes remain pending until the PostgreSQL adapter and representative dataset are available.

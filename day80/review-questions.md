# Day 80 — Review questions

## Q1. Four API instances have a pool maximum of 30 each, and PostgreSQL allows 100 connections. What happens, and what is the fix?

Four pools can open up to **120 connections**. They can exceed the server-wide limit of 100, so later connection attempts fail or wait until a connection is available. Reduce the per-instance pool limit and budget for every other process that connects to PostgreSQL. For example, 10 per API instance means at most 40 across four instances, leaving capacity for workers, migrations, monitoring and administration. Monitor pool waits and tune from actual concurrency rather than simply increasing the limit.

## Q2. Why does node-postgres return a BIGINT as a string, and what must the DTO mapping do?

JavaScript numbers cannot represent every integer beyond 2^53-1 exactly. Returning PostgreSQL BIGINT as a string avoids silently rounding a large identifier or amount. The API should preserve the value as a string at the JSON boundary. This current capstone retains its existing numeric response IDs for compatibility, so its repository converts BIGINT only after checking `Number.isSafeInteger`; it throws rather than silently corrupting an out-of-range value.

## Q3. Name two things Prisma gives over the raw driver, and one thing it takes away that you must deliberately get back.

Prisma provides generated TypeScript query/model types and relation-aware reads/writes (it also parameterizes normal client queries and supports migrations). Its abstraction can hide the SQL and query plan. Turn on development query logging, inspect the statements and parameters, and use `$queryRaw` with tagged-template parameters only when a query needs explicit SQL control. Never assemble SQL values or identifiers from request text.

## Q4. A write inside a `$transaction` callback uses `this.prisma` instead of `tx`. What goes wrong, and when do you notice?

The global Prisma client can borrow a different pooled connection, so that write is outside the transaction. If a later statement through `tx` fails, the transaction rolls back but the separate write may already have committed. You notice it when the failed workflow leaves partial data behind. Every write that belongs to the unit of work must use the callback's `tx` client.

## Q5. A duplicate licence number reaches the database. Trace SQLSTATE to Prisma code to the HTTP response.

PostgreSQL reports **23505** (unique violation). Prisma normally translates a unique constraint failure into **P2002** with metadata identifying the target. The global Nest exception filter translates P2002 to **409 Conflict** using the existing five-field API error envelope; it does not expose the raw database message. In this Addis Eats schema the analogous unique field is the user's email or a dish SKU, not a licence number.

## Q6. An endpoint returns 20 orders but issues 21 queries. Name the fault, fix it, and explain how to detect it.

That is the **N+1 query problem**: one query loads 20 orders, then one query per order loads its items. Fetch the relation with Prisma's `include` (or a narrow nested `select`) so Prisma loads the parent and related records in a bounded number of queries. Development query logging exposes the 21 statements; count the SQL statements for one endpoint request and compare that with the expected query shape.

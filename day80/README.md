# Day 80 — PostgreSQL from NestJS

## Repository deliverables

- [Prisma schema mapped to Day 78](../day75/capstone-project/prisma/schema.prisma)
- [Prisma service and global module](../day75/capstone-project/src/prisma/)
- [Prisma-backed user and order repositories](../day75/capstone-project/src/users/users.repository.ts) and [orders repository](../day75/capstone-project/src/orders/order.repository.ts)
- [Global Prisma/PostgreSQL error mapping](../day75/capstone-project/src/common/filters/all-exceptions.filter.ts)
- [Migration baseline and reference fixtures](../day75/capstone-project/prisma/migrations/)
- [Database setup, migration and verification guide](../day75/capstone-project/docs/database.md)
- [Real PostgreSQL rollback and persistence tests](../day75/capstone-project/src/orders/orders.repository.integration.spec.ts)
- [Review answers](./review-questions.md)

## In-class exercise status

The user/authentication repository and order repository now use Prisma/PostgreSQL. Order-list filtering, sorting, visibility, and pagination are performed in the repository's Prisma query. The order and its line rows are nested in one transaction. The health check verifies database connectivity. The HTTP route paths, request bodies, response DTOs and Swagger contracts are preserved; controller methods now expose asynchronous return types for the database calls.

The existing Day 78 schema is mapped in the `addis_eats` PostgreSQL schema. The baseline migration includes the Day 78 tables and Day 79 indexes. Existing databases must mark `0_init` as applied; a new database deploys the baseline. See the database guide before running either workflow.

## Not claimed yet

The package manifest has Prisma 6.19.3, but `package-lock.json` still needs to be regenerated with `npm install` after pulling. Prisma client generation, `prisma validate`, Nest build, Postman regression, and PostgreSQL integration tests have not been run in this environment.

Restaurant/dish, support/triage, and image-metadata repositories are not yet migrated; those remain part of the homework mini-project. The full "every endpoint" mini-project is not claimed complete.

## Six slide review questions

See [review-questions.md](./review-questions.md).

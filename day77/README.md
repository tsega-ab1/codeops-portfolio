# Day 77 — Database Theory

**Module 5 · IBT CodeOps · Addis Eats**

This folder records the Day 77 database-design work. The lecture explicitly says **no SQL today**: first decide what the relations, keys, relationships, constraints and delete rules should be. The resulting design is the blueprint for the PostgreSQL implementation that follows.

## Deliverables

| File | Purpose |
|---|---|
| [normalization.md](./normalization.md) | 1NF → 2NF → 3NF, the three anomalies, and justified exceptions |
| [schema-design.md](./schema-design.md) | 3NF relation catalogue, keys, domains, integrity and delete rules |
| [er-diagram.md](./er-diagram.md) | Crow’s-foot ER diagram for the Addis Eats API data model |
| [review-questions.md](./review-questions.md) | Answers to the six lecture review questions |
| [courier-payouts-exercise.md](./courier-payouts-exercise.md) | Status and input checklist for the separate 40-row in-class exercise |

## What is complete

The Addis Eats mini-project is designed from the actual Day 75 NestJS capstone snapshot and the Day 77 lecture. The design accounts for the current `User`, `Restaurant`, `Dish`, `Order` and `SupportMessage` types, existing repository interfaces, order ownership, dish price snapshots, support-triage audit data, image-storage keys and the existing API contract.

The diagram is text-based Mermaid so it can be reviewed and versioned alongside the code. It is the **Addis Eats mini-project diagram**, not a claim that the separate courier-payout diagram has been completed.

## Explicit scope boundaries

- This is a logical schema-design assignment, not a migration or running PostgreSQL implementation.
- The existing API uses numeric IDs and currently stores repositories in memory. The design specifies a stable relational target and records the compatibility changes required for persistence.
- The Day 75 API does not currently persist payment settlement records. The optional `payments` relation is marked as a planned extension, not a shipped feature.
- The separate courier-payout exercise requires the instructor-provided `courier_payouts.csv` (40 rows). That data file was not present in the uploaded Day 77 lecture or the connected portfolio repository when this work was prepared. Its row-specific anomalies are therefore left pending rather than fabricated.

## Storage responsibilities from Module 5

- **PostgreSQL:** authoritative users, restaurants, dishes, orders, order items and support records.
- **MongoDB:** flexible delivery events, courier telemetry and variable-shaped operational documents.
- **Neo4j:** connected-data use cases such as courier routing, referral chains and recommendations.
- **Object storage:** image bytes; PostgreSQL stores only location-independent keys and metadata.
- **Redis/BullMQ:** transient queue and worker coordination. Queue state is not duplicated into the relational core merely to make every technology look relational.

## Design rule

Normalize transactional records to 3NF first. Keep only documented historical snapshots or measured read optimizations, identify the authoritative copy, and state how every retained copy is maintained.

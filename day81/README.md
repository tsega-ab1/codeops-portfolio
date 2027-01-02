# Day 81 — MongoDB: Documents & CRUD

## Exercise deliverables

- [Collection validator](./mongo/01_schema.js)
- [Eight projected queries and the array-matching trap](./mongo/02_queries.js)
- [Three atomic update examples](./mongo/03_updates.js)
- [Reproducible 4,000-event fixture generator](./mongo/00_generate_events.js)
- [Embed/reference decisions](./mongo/design.md)
- [Six review answers](./review-questions.md)

## Run locally

The commands below assume MongoDB 7 is running on localhost. Change MONGO_URI if your local MongoDB uses another address.

~~~bash
cd day81/mongo
export MONGO_URI="mongodb://127.0.0.1:27017/addis_eats"

# 1. Create or update the validator and prove that a missing orderId is rejected.
mongosh "$MONGO_URI" --file 01_schema.js

# 2. Generate a local substitute fixture, then import it as BSON dates and integers.
node 00_generate_events.js
mongosh "$MONGO_URI" --eval 'db.delivery_events.deleteMany({})'
mongoimport --uri="$MONGO_URI" --collection=delivery_events --file=events.json --jsonArray

# 3. Run the eight read queries and the update examples.
mongosh "$MONGO_URI" --file 02_queries.js
mongosh "$MONGO_URI" --file 03_updates.js
~~~

If mongoimport is not installed, install the MongoDB Database Tools package for your operating system. mongosh and mongoimport are separate tools.

## About the fixture and handout

The Day81 slides refer to an instructor-supplied events.json, an eight-question handout, and a query file containing a deliberate array bug. Those companion files were not present in the material available for this implementation. To keep the exercise runnable, 00_generate_events.js creates a clearly synthetic substitute with exactly 4,000 events, 600 distinct orders, and the five event types shown in the slides. The eight queries are practical exercises derived from slide examples, not a claim to reproduce the missing handout.

When the official fixture and handout are provided, use the official events.json in place of the generated file and adapt the queries to the exact questions. The schema requires only the core fields orderId, type, and at; optional fields are validated when present.

## Acceptance checks

After import, run:

~~~javascript
db.delivery_events.countDocuments()                  // 4000
db.delivery_events.distinct("orderId").length         // 600
db.delivery_events.distinct("type").sort()            // five event types
db.runCommand({ validate: "delivery_events" }).valid  // true
~~~

The schema script also attempts an invalid insert without orderId; it must fail validation. The query script uses a projection in every result query and prints the different counts produced by the intentionally incorrect array filter and its corrected $elemMatch form. The update script uses only update operators and bounds the notes array to five entries.

## Data-design boundary

This collection stores delivery history and event snapshots. Orders, payments, balances, and other records requiring relational constraints or multi-record financial transactions remain in PostgreSQL, as the slides specify. Courier telemetry that grows without a bound belongs in a separate collection rather than inside one courier document.

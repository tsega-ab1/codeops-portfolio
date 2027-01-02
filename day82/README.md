# Day 82 — MongoDB: Aggregation, Indexing & Code

This folder follows the Day 82 slides. It assumes the Day 81 MongoDB database and collections are available.

## Contents

- `04_pipelines.js`: six aggregation examples built from the fields explicitly shown in the slides.
- `05_indexes.js`: single, compound, partial, multikey and TTL index examples, plus explain helpers.
- `review-questions.md`: answers to the six slide review questions.
- `performance.md`: record actual before/after explain measurements here.

## Environment

Set `MONGO_URI` to the database URI. Never commit credentials.

```bash
export MONGO_URI='mongodb://127.0.0.1:27017/addis_eats'
mongosh "$MONGO_URI" --file 04_pipelines.js
mongosh "$MONGO_URI" --file 05_indexes.js
```

The pipeline script defines reusable pipelines and prints explain output. It does not insert, update or delete application data. It expects the slide-described collections/fields:
- `delivery_events`: `type`, `at`, `location.area`, `orderId`, `courier.id`
- `couriers`: `_id` and courier profile fields
- `orders_view`: `status`, `placedAt`, `area`, `items.sku`, `items.qty`, `items.unitSantim`
- `courier_pings`: date field `at`

The six instructor exercise questions and `events_bulk.js` (900,000 records) were not included with the supplied slides. The six pipelines here are therefore clearly labelled slide-derived practice examples, not a reconstruction of the missing exercise sheet. Run performance measurements only against the official fixture before recording acceptance results.

## Important

- Do not claim an index improved a query until the before/after `explain("executionStats")` output proves it.
- Do not fabricate timings or examined-document counts.
- TTL deletion is asynchronous; test with a deliberately expired document in a disposable collection.
- The `orders_view` report is the exact report shape shown in the slides; it is not guaranteed to exist in the Day 81 seed.
- Backend wiring is intentionally not represented as complete in this folder. Add the MongoDB client and repository to the Nest application only after the official event fixture/contract is available and the endpoint's response shape is agreed.

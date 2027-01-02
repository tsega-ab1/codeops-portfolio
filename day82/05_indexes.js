/*
 * Day 82 index examples. Run only after confirming the relevant collections/fields exist.
 * Indexes are persistent database changes. Review names and existing indexes first.
 */
const events = db.getCollection("delivery_events");

// Single-field lookup.
events.createIndex({ orderId: 1 }, { name: "event_order_id" });

// Compound index for area equality + descending timestamp sort/range.
// Follows Equality, Sort, Range (ESR); leftmost prefix supports area-only queries.
events.createIndex({ "location.area": 1, at: -1 }, { name: "area_at_desc" });

// Partial index for the failed-delivery dashboard. The query must include type: "failed".
events.createIndex(
  { "location.area": 1, at: -1 },
  { name: "failed_area_at_desc", partialFilterExpression: { type: "failed" } }
);

// Multikey index: one array field only. Requires order documents with items[].sku.
db.getCollection("orders_view").createIndex(
  { "items.sku": 1 },
  { name: "order_items_sku" }
);

// TTL retention example. MongoDB's TTL monitor deletes expired documents asynchronously.
// Confirm the field is a BSON Date and that 30 days is the approved retention policy.
db.getCollection("courier_pings").createIndex(
  { at: 1 },
  { name: "courier_pings_ttl_30d", expireAfterSeconds: 30 * 24 * 60 * 60 }
);

// Inspect index definitions and query plans. Compare these outputs before and after
// each candidate index; remove indexes that do not improve the target query.
print("\n=== delivery_events indexes ===");
printjson(events.getIndexes());

print("\n=== area equality explain ===");
printjson(events.find({ "location.area": "Bole" }).explain("executionStats"));

print("\n=== area equality + time range + descending sort explain ===");
const lastWeek = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
printjson(
  events.find({ "location.area": "Bole", at: { $gte: lastWeek } })
    .sort({ at: -1 })
    .explain("executionStats")
);

print("\n=== failed-event partial-index candidate explain ===");
printjson(
  events.find({ type: "failed", "location.area": "Bole", at: { $gte: lastWeek } })
    .sort({ at: -1 })
    .explain("executionStats")
);

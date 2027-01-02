/*
 * Day 82 aggregation practice.
 * These are slide-derived examples, not the missing six-question instructor sheet.
 * Run with: mongosh "$MONGO_URI" --file 04_pipelines.js
 */
const dbName = db.getName();
const events = db.getCollection("delivery_events");

// Keep the time boundary explicit and reproducible when desired:
//   mongosh ... --eval 'globalThis.lastWeek = new Date(Date.now()-7*86400000)' --file ...
const lastWeek = globalThis.lastWeek || new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
const monthAgo = globalThis.monthAgo || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

// 1. Failed deliveries per area in the last seven days.
const failedPerArea = [
  { $match: { type: "failed", at: { $gte: lastWeek } } },
  { $group: { _id: "$location.area", failures: { $sum: 1 }, lastAt: { $max: "$at" } } },
  { $sort: { failures: -1, _id: 1 } },
  { $limit: 5 }
];

// 2. Event counts per type, last seven days.
const eventsByType = [
  { $match: { at: { $gte: lastWeek } } },
  { $group: { _id: "$type", events: { $sum: 1 }, latestAt: { $max: "$at" } } },
  { $sort: { events: -1, _id: 1 } },
  { $project: { _id: 0, type: "$_id", events: 1, latestAt: 1 } }
];

// 3. Recent events for one area. The area filter remains first and can use an index.
const recentEventsInBole = [
  { $match: { "location.area": "Bole", at: { $gte: lastWeek } } },
  { $sort: { at: -1 } },
  { $limit: 100 },
  { $project: { _id: 1, orderId: 1, type: 1, at: 1, "location.area": 1, "courier.id": 1 } }
];

// 4. Join courier information. The foreign collection should have an index on _id
// (MongoDB creates this automatically). $lookup emits an array; unwind it deliberately.
const eventsWithCourier = [
  { $match: { type: "failed", at: { $gte: lastWeek }, "courier.id": { $exists: true } } },
  { $lookup: { from: "couriers", localField: "courier.id", foreignField: "_id", as: "courierDoc" } },
  { $unwind: { path: "$courierDoc", preserveNullAndEmptyArrays: false } },
  { $project: { _id: 1, orderId: 1, type: 1, at: 1, area: "$location.area", courier: "$courierDoc" } },
  { $limit: 100 }
];

// 5. Dashboard: area counts, type counts and overall count in one pass.
const dashboardFacet = [
  { $match: { at: { $gte: lastWeek } } },
  { $facet: {
    byArea: [
      { $group: { _id: "$location.area", n: { $sum: 1 } } },
      { $sort: { n: -1, _id: 1 } }
    ],
    byType: [
      { $group: { _id: "$type", n: { $sum: 1 } } },
      { $sort: { n: -1, _id: 1 } }
    ],
    total: [{ $count: "events" }]
  } }
];

// 6. The full order/dish report as presented in the slides.
// Requires orders_view to expose the exact fields used below.
const dishRevenueByArea = [
  { $match: { status: "delivered", placedAt: { $gte: monthAgo } } },
  { $unwind: "$items" },
  { $group: {
    _id: { area: "$area", sku: "$items.sku" },
    qty: { $sum: "$items.qty" },
    revenue: { $sum: { $multiply: ["$items.qty", "$items.unitSantim"] } },
    orders: { $addToSet: "$_id" }
  } },
  { $addFields: { orderCount: { $size: "$orders" } } },
  { $match: { revenue: { $gte: 500000 } } },
  { $project: { _id: 0, area: "$_id.area", sku: "$_id.sku", qty: 1, revenue: 1, orderCount: 1 } },
  { $sort: { revenue: -1 } },
  { $limit: 20 }
];

const examples = [
  ["failedPerArea", failedPerArea],
  ["eventsByType", eventsByType],
  ["recentEventsInBole", recentEventsInBole],
  ["eventsWithCourier", eventsWithCourier],
  ["dashboardFacet", dashboardFacet]
];

for (const [name, pipeline] of examples) {
  print("\n=== " + name + " ===");
  printjson(events.aggregate(pipeline).toArray());
  print("\n--- executionStats ---");
  printjson(events.explain("executionStats").aggregate(pipeline));
}

print("\n=== dishRevenueByArea (orders_view) ===");
printjson(db.getCollection("orders_view").aggregate(dishRevenueByArea).toArray());
print("\n--- orders_view executionStats ---");
printjson(db.getCollection("orders_view").explain("executionStats").aggregate(dishRevenueByArea));

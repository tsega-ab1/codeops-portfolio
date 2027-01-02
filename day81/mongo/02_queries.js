/*
 * Day 81 — eight read exercises.
 * Every result query uses a projection and a bounded result set.
 */
"use strict";

const events = db.getCollection("delivery_events");

function showQuery(label, cursor) {
  print("\n--- " + label + " ---");
  let shown = 0;
  cursor.forEach(function (document) {
    printjson(document);
    shown += 1;
  });
  print("Documents shown: " + shown);
}

const oneDayStart = ISODate("2026-03-14T00:00:00.000Z");
const nextDayStart = ISODate("2026-03-15T00:00:00.000Z");

// 1. Read one order's event trail, oldest first.
showQuery(
  "Q1 — one order timeline",
  events.find(
    { orderId: "ord_0100" },
    { _id: 0, orderId: 1, type: 1, at: 1, "courier.name": 1, "location.area": 1 }
  ).sort({ at: 1 }).limit(20)
);

// 2. Find courier assignments for couriers whose names begin with Dawit.
showQuery(
  "Q2 — courier name prefix",
  events.find(
    { type: "courier_assigned", "courier.name": /^Dawit/ },
    { _id: 0, orderId: 1, type: 1, at: 1, "courier.id": 1, "courier.name": 1 }
  ).sort({ at: -1 }).limit(10)
);

// 3. Find events in Bole or Piassa during the fixture's date.
showQuery(
  "Q3 — area membership and date range",
  events.find(
    {
      "location.area": { $in: ["Bole", "Piassa"] },
      at: { $gte: oneDayStart, $lt: nextDayStart }
    },
    { _id: 0, orderId: 1, type: 1, at: 1, "location.area": 1 }
  ).sort({ at: -1 }).limit(10)
);

// 4. Find failed events after at least three attempts.
showQuery(
  "Q4 — comparison operators",
  events.find(
    { type: "failed", attempts: { $gte: 3 } },
    { _id: 0, orderId: 1, type: 1, at: 1, attempts: 1, "location.area": 1 }
  ).sort({ attempts: -1, at: -1 }).limit(10)
);

// 5. Use a logical OR: failed events or events with five or more attempts.
showQuery(
  "Q5 — logical OR",
  events.find(
    { $or: [{ type: "failed" }, { attempts: { $gte: 5 } }] },
    { _id: 0, orderId: 1, type: 1, at: 1, attempts: 1 }
  ).sort({ at: -1 }).limit(10)
);

// 6. Delivered events have no ETA field; missing is different from null.
showQuery(
  "Q6 — field does not exist",
  events.find(
    { etaMinutes: { $exists: false } },
    { _id: 0, orderId: 1, type: 1, at: 1, "courier.name": 1 }
  ).sort({ at: -1 }).limit(10)
);

// 7. Find documents containing both tags, regardless of their array order.
showQuery(
  "Q7 — array contains every requested tag",
  events.find(
    { tags: { $all: ["dinner", "spicy"] } },
    { _id: 0, orderId: 1, type: 1, at: 1, tags: 1 }
  ).sort({ at: -1 }).limit(10)
);

// 8. Correctly require one option element to satisfy both predicates.
const incorrectArrayFilter = {
  "options.name": "spice",
  "options.level": 1
};
const correctArrayFilter = {
  options: {
    $elemMatch: { name: "spice", level: 1 }
  }
};

print("\n--- Q8 — diagnosing the array predicate trap ---");
print("Independent-element filter matches: " + events.countDocuments(incorrectArrayFilter));
print("Single-element $elemMatch filter matches: " + events.countDocuments(correctArrayFilter));
print("The first filter looks plausible because both predicates match somewhere in the options array; they can be satisfied by two different elements.");

showQuery(
  "Q8 — corrected $elemMatch query",
  events.find(
    correctArrayFilter,
    { _id: 0, orderId: 1, type: 1, at: 1, options: 1 }
  ).sort({ at: -1 }).limit(10)
);

/*
 * Day 81 — server-side atomic updates.
 * The selected document is a known courier_assigned event in the local fixture.
 */
"use strict";

const events = db.getCollection("delivery_events");
const target = events.findOne(
  { orderId: "ord_0100", type: "courier_assigned" },
  { _id: 1 }
);

if (!target) {
  throw new Error("Could not find the fixture event. Import events.json before running updates.");
}

// 1. Change selected fields without replacing the location subdocument.
const setResult = events.updateOne(
  { _id: target._id },
  {
    $set: {
      "location.area": "Piassa",
      etaMinutes: 15,
      updatedAt: new Date()
    }
  }
);

// 2. Increment on the server to avoid a read-modify-write lost update.
const incrementResult = events.updateOne(
  { _id: target._id },
  { $inc: { attempts: 1 } }
);

// 3. Append notes and cap the array at its five newest entries.
const pushResult = events.updateOne(
  { _id: target._id },
  {
    $push: {
      notes: {
        $each: ["Courier confirmed the route.", "Customer contact attempted."],
        $slice: -5
      }
    }
  }
);

print("Updated with $set: " + setResult.modifiedCount);
print("Updated with $inc: " + incrementResult.modifiedCount);
print("Updated with bounded $push: " + pushResult.modifiedCount);

print("\nFinal selected document (projected):");
printjson(events.findOne(
  { _id: target._id },
  {
    _id: 0,
    orderId: 1,
    type: 1,
    attempts: 1,
    etaMinutes: 1,
    location: 1,
    notes: 1,
    updatedAt: 1
  }
));

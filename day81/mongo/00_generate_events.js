/*
 * Reproducible local substitute for the instructor's events.json.
 * Generates 4,000 delivery events across 600 orders and five event types.
 * Output uses Extended JSON so mongoimport restores at as a BSON Date.
 *
 * This is synthetic practice data, not the missing instructor fixture.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const eventTypesForSix = [
  "placed",
  "courier_assigned",
  "failed",
  "courier_assigned",
  "picked_up",
  "delivered"
];

const eventTypesForSeven = [
  "placed",
  "courier_assigned",
  "failed",
  "courier_assigned",
  "picked_up",
  "failed",
  "delivered"
];

const couriers = [
  { id: "crr_18", name: "Dawit Tesfaye", vehicle: "motorbike" },
  { id: "crr_19", name: "Hana Alemu", vehicle: "bicycle" },
  { id: "crr_20", name: "Mekdes Bekele", vehicle: "motorbike" },
  { id: "crr_21", name: "Yonas Girma", vehicle: "car" },
  { id: "crr_22", name: "Mimi Tadesse", vehicle: "motorbike" }
];

const areas = [
  { name: "Bole", lat: 8.9942, lng: 38.7897 },
  { name: "Piassa", lat: 9.0348, lng: 38.7469 },
  { name: "Kazanchis", lat: 9.0146, lng: 38.7663 },
  { name: "Sar Bet", lat: 8.9878, lng: 38.7601 },
  { name: "Megenagna", lat: 9.0201, lng: 38.8062 },
  { name: "Mexico", lat: 8.9994, lng: 38.7525 }
];

const baseTime = Date.parse("2026-03-14T08:00:00.000Z");
const documents = [];

for (let orderIndex = 0; orderIndex < 600; orderIndex += 1) {
  const orderNumber = String(orderIndex + 1).padStart(4, "0");
  const orderId = "ord_" + orderNumber;
  const eventTypes = orderIndex < 400 ? eventTypesForSeven : eventTypesForSix;
  const courier = couriers[orderIndex % couriers.length];
  const area = areas[orderIndex % areas.length];

  // Every event carries a bounded order-line snapshot for history views.
  // The separate option entries intentionally demonstrate why array predicates
  // on different elements must be joined with $elemMatch.
  const items = [
    {
      sku: "doro-wat",
      quantity: orderIndex % 4 === 0 ? 1 : 2,
      unitPriceSantim: 35000
    },
    {
      sku: "shiro",
      quantity: 2,
      unitPriceSantim: 18000
    }
  ];

  const options = [
    {
      name: "spice",
      level: orderIndex % 5 === 0 ? 1 : 3,
      extraSantim: 0
    },
    {
      name: "side",
      level: 1,
      extraSantim: 2000
    }
  ];

  for (let step = 0; step < eventTypes.length; step += 1) {
    const type = eventTypes[step];
    const timestamp = baseTime + orderIndex * 60000 + step * 20000;
    const event = {
      orderId: orderId,
      type: type,
      at: { $date: new Date(timestamp).toISOString() },
      courier: step === 0 ? null : courier,
      location: {
        area: area.name,
        lat: area.lat,
        lng: area.lng
      },
      attempts: Math.max(1, step),
      items: items,
      options: options,
      tags: orderIndex % 3 === 0
        ? ["dinner", "spicy"]
        : (orderIndex % 2 === 0 ? ["lunch", "mild"] : ["breakfast", "spicy"])
    };

    if (type !== "delivered") {
      event.etaMinutes = 8 + ((orderIndex + step) % 45);
    }

    documents.push(event);
  }
}

const distinctOrders = new Set(documents.map(function (event) {
  return event.orderId;
}));
const distinctTypes = new Set(documents.map(function (event) {
  return event.type;
}));

if (documents.length !== 4000 || distinctOrders.size !== 600 || distinctTypes.size !== 5) {
  throw new Error("Fixture invariants failed; refusing to write an unexpected data set.");
}

const outputPath = path.join(__dirname, "events.json");
fs.writeFileSync(outputPath, JSON.stringify(documents) + "\n", "utf8");

console.log("Generated " + documents.length + " synthetic delivery events.");
console.log("Distinct orders: " + distinctOrders.size + "; event types: " + Array.from(distinctTypes).sort().join(", "));
console.log("Output: " + outputPath);

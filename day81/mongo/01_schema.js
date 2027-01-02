/*
 * Day 81 — create or update the delivery_events collection validator.
 * Run from mongosh against the addis_eats database.
 */
"use strict";

const collectionName = "delivery_events";

const validator = {
  $jsonSchema: {
    bsonType: "object",
    required: ["orderId", "type", "at"],
    properties: {
      orderId: {
        bsonType: "string",
        pattern: "^ord_[0-9]+$",
        description: "Reference to the authoritative order in PostgreSQL."
      },
      type: {
        bsonType: "string",
        enum: ["placed", "courier_assigned", "picked_up", "delivered", "failed"]
      },
      at: {
        bsonType: "date",
        description: "Event time stored as a BSON Date in UTC."
      },
      courier: {
        bsonType: ["object", "null"],
        properties: {
          id: { bsonType: "string" },
          name: { bsonType: "string", maxLength: 100 },
          vehicle: { bsonType: "string", enum: ["motorbike", "bicycle", "car"] }
        },
        required: ["id", "name"]
      },
      location: {
        bsonType: "object",
        properties: {
          area: { bsonType: "string", maxLength: 80 },
          lat: { bsonType: "double", minimum: -90, maximum: 90 },
          lng: { bsonType: "double", minimum: -180, maximum: 180 }
        },
        required: ["area", "lat", "lng"]
      },
      etaMinutes: {
        bsonType: ["int", "long"],
        minimum: 0,
        maximum: 240
      },
      attempts: {
        bsonType: ["int", "long"],
        minimum: 1
      },
      items: {
        bsonType: "array",
        maxItems: 50,
        items: {
          bsonType: "object",
          required: ["sku", "quantity", "unitPriceSantim"],
          properties: {
            sku: { bsonType: "string", maxLength: 80 },
            quantity: { bsonType: ["int", "long"], minimum: 1, maximum: 100 },
            unitPriceSantim: { bsonType: ["int", "long"], minimum: 0 }
          }
        }
      },
      options: {
        bsonType: "array",
        maxItems: 30,
        items: {
          bsonType: "object",
          required: ["name", "level", "extraSantim"],
          properties: {
            name: { bsonType: "string", maxLength: 80 },
            level: { bsonType: ["int", "long"], minimum: 0, maximum: 10 },
            extraSantim: { bsonType: ["int", "long"], minimum: 0 }
          }
        }
      },
      tags: {
        bsonType: "array",
        maxItems: 20,
        items: { bsonType: "string", maxLength: 40 }
      },
      notes: {
        bsonType: "array",
        maxItems: 5,
        items: { bsonType: "string", maxLength: 240 }
      },
      updatedAt: { bsonType: "date" }
    }
  }
};

const existing = db.getCollectionInfos({ name: collectionName })[0];

if (existing) {
  const result = db.runCommand({
    collMod: collectionName,
    validator: validator,
    validationLevel: "strict",
    validationAction: "error"
  });

  if (result.ok !== 1) {
    throw new Error("Could not update collection validator: " + tojson(result));
  }
  print("Updated validator on existing collection: " + collectionName);
} else {
  db.createCollection(collectionName, {
    validator: validator,
    validationLevel: "strict",
    validationAction: "error"
  });
  print("Created collection with validator: " + collectionName);
}

const events = db.getCollection(collectionName);

// Prove that the collection rejects a document missing the required orderId.
const probeId = new ObjectId();
let rejected = false;

try {
  events.insertOne({
    _id: probeId,
    type: "placed",
    at: new Date()
  });
} catch (error) {
  rejected = true;
  print("PASS: validator rejected a document without orderId.");
}

if (!rejected) {
  events.deleteOne({ _id: probeId });
  throw new Error("Validator did not reject the missing-orderId probe.");
}

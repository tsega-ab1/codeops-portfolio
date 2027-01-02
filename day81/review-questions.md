# Day 81 — Review questions

These answers follow the six review questions on slide 27.

## Q1. Give two Addis Eats datasets that belong in MongoDB and two that must stay in PostgreSQL, with the test you applied to each.

**MongoDB:** delivery_events, because event types carry different fields and can evolve; and courier_pings, because they are high-volume, append-oriented telemetry read as a trail. **PostgreSQL:** orders and payments, because they require relational constraints, foreign keys, transaction safety and financial consistency.

The test is whether records share a stable shape and whether they must remain consistent with related records at all times. A changing semi-structured shape is a document-store candidate; strong relational and transactional requirements point to PostgreSQL.

## Q2. A find on _id returns nothing even though the document exists and you copied the id correctly. Explain, and give the fix in your own track.

The stored _id may be a BSON ObjectId while the copied value is a string. MongoDB does not coerce them, so the query returns no match. In Node.js, convert at the application boundary with new ObjectId(idString) from the MongoDB BSON driver, after validating the string format.

## Q3. What is the difference between a field set to null, a field set to "", and a field that is absent — and which operator distinguishes the third?

null means the field exists and its value is explicitly null. An empty string means the field exists and contains an empty string. An absent field was not stored at all. Use $exists to test field presence, for example { etaMinutes: { $exists: false } }.

## Q4. A query filters on two conditions over the same array and returns documents that should not match. Name the fault and write the correct query.

The predicates are being satisfied by different elements in the same array. Use $elemMatch to require one element to satisfy both conditions:

~~~javascript
{
  options: {
    $elemMatch: { name: "spice", level: 1 }
  }
}
~~~

Without $elemMatch, options.name: "spice" can match one element while options.level: 1 matches another.

## Q5. The courier name is embedded in forty thousand delivery events, and the courier renames. State the two defensible responses and pick one.

Either accept the old name as a historical snapshot, or update every event that is intended to represent the courier's current name. I choose the historical snapshot: the name describes who the courier was at the time of the event. The courier ID still supports a lookup of the current profile.

## Q6. A colleague proposes embedding all of a courier’s pings in the courier document. Give the three questions from Section 4 and your verdict.

Ask: **Is it read together? Does it change independently? Is it bounded?** Pings are not reliably read together with the courier profile, arrive continuously, and have no safe fixed maximum. They are unbounded, so they should be referenced in a separate courier_pings collection, not embedded in one growing courier document. This avoids the 16 MB document limit and unbounded-array growth problem.

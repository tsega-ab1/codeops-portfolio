# Day81 — delivery_events document design

## Purpose and boundary

A document represents one event in an order's delivery history. It is an append-oriented history record: the event's type and timestamp describe what happened, while selected courier, location, and order-line fields are snapshots that make the event useful without another read.

The order, payment, balance, and other strongly relational records remain authoritative in PostgreSQL. MongoDB stores the semi-structured delivery history described in the Day81 slides. Courier pings are a separate collection because their volume is unbounded and they are written continuously.

## Field-by-field decisions

| Field | Decision | Reason and trade-off |
|---|---|---|
| `_id` | MongoDB-generated ObjectId | Unique indexed document identity. Its embedded timestamp is only approximate ordering; business event time is the explicit `at` field. |
| `orderId` | Reference to PostgreSQL; store the string | The order is authoritative in PostgreSQL. MongoDB does not enforce a foreign key, so the API must validate the reference when creating an event. |
| `type` | Embed as a scalar | A short event discriminator is needed in every event query and has a finite vocabulary validated by the collection. |
| `at` | Embed as BSON Date | The event timestamp is read with the event and supports chronological sorting. It is stored explicitly rather than inferred from ObjectId. |
| `courier.id` | Reference value inside an embedded snapshot | It identifies the courier if a later lookup is required, without copying the entire courier record. |
| `courier.name` and `courier.vehicle` | Embed as an extended reference | These fields are routinely displayed with an event. The copied name is a historical fact: a later courier rename should not rewrite old events. |
| `location.area`, `lat`, `lng` | Embed | They describe the event at that moment, are read together, and are bounded. A location change does not require another collection read. |
| `etaMinutes`, `attempts` | Embed as numeric scalars | They are event-specific values queried directly. ETA may be absent when it no longer applies; absent is not the same as null. |
| `items[]` | Embed a bounded order-line snapshot | An order has a bounded number of lines and the historical event may need to render those lines. This is a snapshot, not a replacement for PostgreSQL order items. Santim remains an integer. |
| `options[]` | Embed a bounded customization snapshot | Option groups are read with the event's item context and have a bounded size. Use `$elemMatch` when more than one predicate must match the same option element. |
| `tags[]` | Embed a small bounded array | Tags are a compact read-time classification. The validator caps the number and length of tags. |
| `notes[]` | Embed only the recent five notes | The update uses `$push` with `$slice: -5`. An unlimited note history would be moved to its own collection. |
| `updatedAt` | Embed as BSON Date when a mutable event field changes | It records a later maintenance update; it is not substituted for the original event time. |

## Relationship questions

1. **Is it read together?** Courier name, vehicle and event location are normally rendered with the event, so they are embedded as snapshots.
2. **Does it change independently?** A courier's current profile can change independently. The event's copied name and vehicle remain historical values; the courier ID points back to the current record if needed.
3. **Is it bounded?** An event's item/options snapshot is bounded. A courier's stream of pings is not, so pings are referenced by courier ID in a separate `courier_pings` collection.

This follows the Day81 rule: store together what is read together, unless the data is unbounded or a copy must stay synchronized with another authoritative record.

## Validation contract

The collection requires `orderId`, `type`, and `at`. The validator checks the event type enum, BSON Date type, numeric ranges, nested snapshot shapes, and array bounds when those optional fields are present. The schema script uses `validationAction: "error"`; a document without `orderId` is deliberately attempted and must be rejected.

The validator does not create relational integrity with PostgreSQL. The application must check that an order exists before writing an event and define what happens when that order is deleted or archived.

## Limits and trade-offs

- MongoDB documents have a 16 MB maximum. The nested line, option and note arrays are bounded.
- Courier pings are not embedded in a courier document. Their volume is unbounded and their write rate is high.
- Duplication is intentional for historical snapshots. If a value must remain identical to an authoritative record, document the update mechanism instead of assuming MongoDB will synchronize it.
- The synthetic fixture uses integer `unitPriceSantim` values, not floating-point ETB amounts.
- The sample's option array includes two different elements so that the independent-path predicate returns false positives; the corrected query uses `$elemMatch`.

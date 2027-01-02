# Day 82 — Review Questions

Answers follow the slide wording and examples.

## Q1. A pipeline groups four million documents and then filters to one group. Rewrite it, and say what the original cost that the rewrite does not.

Move the selective `$match` before `$group`:

```js
[
  { $match: { "location.area": "Bole" } },
  { $group: { _id: "$location.area", n: { $sum: 1 } } }
]
```

The original grouped all four million documents and discarded all but one group afterwards. The rewritten pipeline can use an index on `location.area` while the match is first, reducing the documents entering the group.

## Q2. After $unwind, an "orders per restaurant" figure is three times too high. Explain why, and give the two stages that fix it.

`$unwind` emits one pipeline document per array element. An order with three lines becomes three documents, so `$sum: 1` counts lines rather than distinct orders. Group with `$addToSet: "$_id"` and then use `$size` to calculate the distinct order count (the slides show this with `$addFields`).

## Q3. Give the index for: filter on area exactly, filter on at as a range, sort by at descending. State the field order and the rule you applied.

```js
{ "location.area": 1, at: -1 }
```

Equality on area comes first; timestamp supports the descending sort and range. This applies ESR: Equality, Sort, Range, while respecting the leftmost-prefix rule.

## Q4. An index on { area: 1, at: -1 } exists. Which of a query on area, a query on at, and a query on both can use it?

A query on area alone and a query on both area and at can use the compound index. A query on at alone cannot use it efficiently because area is the leftmost prefix.

## Q5. explain reports nReturned 412 and totalDocsExamined 4,183,920. Say what that ratio means and what you do next.

The ratio is approximately 10,155 documents examined per returned document. That indicates a collection scan or unusable index. Inspect the winning plan, put selective `$match` stages first, add a suitable index based on the query's equality/sort/range fields, then rerun `explain("executionStats")` and compare.

## Q6. Your team wants to read the courier map from a secondary. State what you gain, what you give up, and who should make that call.

Secondary reads can scale read traffic and reduce load on the primary. They may be stale by seconds. The product/team owner must decide whether that staleness is acceptable for the courier map; the driver does not make that product decision.

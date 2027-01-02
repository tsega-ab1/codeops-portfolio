# Day 82 — Performance Evidence

Do not fill this table with estimates. Run each pipeline against the supplied 900,000-event fixture and record the actual winning plan and execution statistics.

| Pipeline | Winning stage before | docsExamined before | nReturned before | ms before | Index added | Winning stage after | docsExamined after | nReturned after | ms after |
|---|---|---:|---:|---:|---|---|---:|---:|---:|
| Failed deliveries by area | | | | | | | | | |
| Events by type | | | | | | | | | |
| Recent events in area | | | | | | | | | |
| Events with courier | | | | | | | | | |
| Dashboard facet | | | | | | | | | |
| Dish revenue by area | | | | | | | | | |

## Interpretation

- Compare `totalDocsExamined` to `nReturned`; the target in the slides is a ratio below 10 after indexing.
- A winning `IXSCAN` alone is not proof of an effective index. Check keys/documents examined and elapsed time.
- Add one index at a time, measure, and retain it only if the target plan improves.
- Record collection size, MongoDB version, query filter, sort, and fixture version with the measurements.
- TTL expiration is asynchronous; record the test document's expiry and when it was actually removed.

## Current evidence status

No MongoDB execution statistics are recorded here. The supplied slide deck refers to `events_bulk.js` and a six-question handout, but those companion files were not supplied in this conversation. Do not mark the acceptance criteria complete until the official fixture and questions have been used.

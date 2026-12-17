# Day 68 decisions

## Is a queue outage allowed to fail an order? **No.**

`NotificationsService.orderPlaced` writes the confirmation job to Redis, waits at most `QUEUE_ADD_TIMEOUT_MS` (1.5 s), and
if that fails it sends the confirmation in-process, exactly as Day 65 did, and logs an ERROR.

- The order is the business; the email is a notification of it. A customer who ordered food and got a 500 because an unrelated
  dependency was down has been hurt far more than one whose receipt arrives a minute late.
- The cost: while Redis is down there are no retries and no durability, only Day 65's best effort. That is why the fallback logs at
  ERROR and why `queue-watch.service.ts` logs queue depth, so an outage is something a person finds out about.
- `create()` stays synchronous. The deck awaits the `add` inside the request; this version does not wait for Redis beyond the
  timeout and never throws, which also means a SLOW Redis cannot slow an order down.
- To make the opposite decision (fail the order): make `create` async, `await this.queue.add(...)` with no `catch`, and write
  the reason here. Somebody will ask in the capstone review.

## Job ids contain no colons

BullMQ throws `Custom Id cannot contain :` for ids like `order-confirmed:4821`, and refuses ids that are only digits. Job ids are
`order-confirmed-4821`, `triage-support-message-12`, `sweep-orphans-<minute>`. The Redis marks (our own keys, not BullMQ's) do use colons.

## Where a duplicate can still come from

At-least-once delivery means the handler must be idempotent. Three layers: the jobId (a second `add` is refused while the job is kept,
the last 1000 completed), the Redis mark `addis:done:order-confirmed:<id>` (30 days), and the in-process `SentLedger`.
The one remaining window: the mail provider accepted the message, and the process died before the mark was written. That is the
"provider-side idempotency key" problem from Day 65; SMTP has none, an HTTP provider usually does.

## The sweep refuses rather than guesses

Grace period (1 hour) so an upload in flight is never swept; no deletion if the reference list cannot be built; refusal when more than
10 files AND more than half of what is stored look orphaned; at most 200 deletions per job, with the job enqueueing its successor.
The repositories are in memory today, so after a restart every previously uploaded file has no record: that is exactly the situation
the "most of the disk looks orphaned" refusal exists for. Use `SWEEP_DRY_RUN=true` first.

## Workers run inside the API process (for now)

The repositories are in memory, so a second process would see no orders and no support messages. Module 5 adds a database;
Module 7 can then boot `JobsModule` alone as a worker container. `SCHEDULER_ENABLED=false` is the switch for "this instance has no clock".

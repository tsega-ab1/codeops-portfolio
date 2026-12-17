// A small inspector for the queues, talking to Redis directly (the API does not need to be running):
//   node scripts/jobs-tool.mjs stats            counts per queue, as JSON
//   node scripts/jobs-tool.mjs failed           the failed jobs, with the reason (addresses masked)
//   node scripts/jobs-tool.mjs dup <orderId>    a SECOND order-confirmed job for the same order, under a different jobId
//   node scripts/jobs-tool.mjs sweep            a sweep-orphans job now, without waiting for the clock
import { Queue } from "bullmq";

const url = new URL(process.env.REDIS_URL || "redis://127.0.0.1:6379");
const connection = { host: url.hostname, port: Number(url.port || 6379), ...(url.password ? { password: decodeURIComponent(url.password) } : {}) };
const NAMES = ["notifications", "ai", "maintenance"];
const mask = (text) => String(text ?? "").replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "***@***").slice(0, 160);

const [command, argument] = process.argv.slice(2);
const queues = Object.fromEntries(NAMES.map((name) => [name, new Queue(name, { connection })]));
try {
  if (command === "stats") {
    const out = {};
    for (const name of NAMES) out[name] = await queues[name].getJobCounts("waiting", "active", "delayed", "failed", "completed");
    console.log(JSON.stringify(out));
  } else if (command === "failed") {
    let any = false;
    for (const name of NAMES) {
      for (const job of await queues[name].getFailed(0, 49)) {
        any = true;
        console.log(`${name}  ${job.name}  id=${job.id}  attempts=${job.attemptsMade}  ${mask(job.failedReason)}`);
      }
    }
    if (!any) console.log("no failed jobs");
  } else if (command === "dup") {
    if (!Number.isInteger(Number(argument))) throw new Error("usage: dup <orderId>");
    // a DIFFERENT jobId, so BullMQ's own deduplication does not hide the bug this exists to catch: the idempotency MARK has to
    const job = await queues.notifications.add("order-confirmed", { orderId: Number(argument) }, { jobId: `dup-order-confirmed-${argument}-${Date.now()}` });
    console.log(`queued ${job.id}`);
  } else if (command === "sweep") {
    const job = await queues.maintenance.add("sweep-orphans", { round: 0 }, { jobId: `manual-sweep-${Date.now()}` });
    console.log(`queued ${job.id}`);
  } else {
    console.error("usage: stats | failed | dup <orderId> | sweep");
    process.exitCode = 2;
  }
} finally {
  await Promise.all(Object.values(queues).map((queue) => queue.close()));
}

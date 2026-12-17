import { parentPort, workerData } from "node:worker_threads";

// Runs on its OWN thread. Stands in for a slow, pure-CPU function (the deck's buildMonthlyCsv): it burns the clock for `ms`.
// The data is COPIED across the boundary (structured clone), and a thread costs roughly 10 MB and a few milliseconds:
// one per request is how a service that was slow becomes a service that falls over, so the controller caps how many run at once.
const end = Date.now() + (workerData as { ms: number }).ms;
let spins = 0;
while (Date.now() < end) spins += 1;
parentPort?.postMessage(spins);

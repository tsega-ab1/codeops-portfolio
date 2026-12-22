import { UnrecoverableError } from "bullmq";
import type { Job } from "bullmq";
import type { PinoLogger } from "nestjs-pino";
import { maskEmailsIn } from "../mail/mask-email.js";

// Day 60 logged every request: an id, a duration, an outcome. A job needs exactly the same, or a queue is a place work goes to disappear.
export function logCompleted(logger: PinoLogger, job: Job): void {
  const started = job.processedOn ?? Date.now();
  const requestId = typeof job.data?.requestId === "string" && /^[A-Za-z0-9._-]{1,128}$/.test(job.data.requestId) ? job.data.requestId : undefined;
  logger.info({ job: job.name, jobId: job.id, ms: (job.finishedOn ?? Date.now()) - started, attempts: job.attemptsMade, ...(requestId ? { requestId } : {}) }, `job completed: ${job.name}`);
}

export function logFailed(logger: PinoLogger, job: Job | undefined, error: Error): void {
  if (job === undefined) {
    logger.error({ reason: maskEmailsIn(error.message).slice(0, 200) }, "a job failed and is no longer known");
    return;
  }
  const attempts = job.opts.attempts ?? 1;
  const final = error instanceof UnrecoverableError || job.attemptsMade >= attempts;
  // never the payload, never an address: a provider's error message often quotes the recipient
  const requestId = typeof job.data?.requestId === "string" && /^[A-Za-z0-9._-]{1,128}$/.test(job.data.requestId) ? job.data.requestId : undefined;
  const fields = { job: job.name, jobId: job.id, attempts: job.attemptsMade, of: attempts, reason: maskEmailsIn(error.message).slice(0, 200), ...(requestId ? { requestId } : {}) };
  if (final) logger.error(fields, `job FAILED for good: ${job.name} (kept in the failed set)`);
  else logger.warn(fields, `job failed, will retry: ${job.name}`);
}

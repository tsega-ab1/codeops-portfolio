import { OnWorkerEvent, Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject } from "@nestjs/common";
import { UnrecoverableError } from "bullmq";
import type { Job } from "bullmq";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { namesFromEmail } from "../common/ai/redact.js";
import { AI_QUEUE, JOB } from "../queue/queue.constants.js";
import { SUPPORT_REPOSITORY } from "../support/support.repository.js";
import type { SupportRepository } from "../support/support.repository.js";
import { TriageService } from "../support/triage.service.js";
import { UsersService } from "../users/users.service.js";
import { logCompleted, logFailed } from "./job-log.js";

// Day 67's triage, off the request path AND durable. TriageService.classify never throws: a provider outage comes back as a FALLBACK
// outcome. To get RETRIES out of that, this worker turns a TRANSIENT fallback (timeout, provider) into a throw, until the last attempt:
// then it saves the fallback, which is exactly what a human-triaged ticket would have been anyway.
@Processor(AI_QUEUE, { concurrency: 2 }) // every job is a metered model call: a small number in flight
export class TriageProcessor extends WorkerHost {
  constructor(
    @InjectPinoLogger(TriageProcessor.name) private readonly logger: PinoLogger,
    @Inject(SUPPORT_REPOSITORY) private readonly repo: SupportRepository,
    private readonly triage: TriageService,
    private readonly users: UsersService,
  ) {
    super();
  }

  async process(job: Job<{ messageId: number }>): Promise<{ status: string }> {
    if (job.name !== JOB.triageSupportMessage) throw new UnrecoverableError(`unknown job ${job.name}`);
    const messageId = job.data?.messageId;
    if (!Number.isInteger(messageId)) throw new UnrecoverableError("triage-support-message needs an integer messageId");

    const message = this.repo.byId(messageId);
    if (!message) throw new UnrecoverableError(`support message ${messageId} no longer exists`);
    // IDEMPOTENT: a job delivered twice must not pay for the model twice or overwrite a human's decision
    if (message.triageStatus !== "PENDING") return { status: "already-triaged" };

    const author = await this.users.findById(message.customerId);
    const outcome = await this.triage.classify(message.text, author ? namesFromEmail(author.email) : []);

    const reason = outcome.audit.reason;
    const transient = outcome.status === "FALLBACK" && (reason === "timeout" || reason === "provider");
    const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    if (transient && !lastAttempt) throw new Error(`triage fell back (${reason}): retrying`);

    this.repo.save({ ...message, triageStatus: outcome.status, category: outcome.category, urgency: outcome.urgency, triage: outcome.audit });
    return { status: outcome.status };
  }

  @OnWorkerEvent("completed")
  onCompleted(job: Job): void {
    logCompleted(this.logger, job);
  }

  @OnWorkerEvent("failed")
  onFailed(job: Job | undefined, error: Error): void {
    logFailed(this.logger, job, error);
  }
}

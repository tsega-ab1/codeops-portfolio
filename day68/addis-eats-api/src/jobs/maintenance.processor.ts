import { InjectQueue, OnWorkerEvent, Processor, WorkerHost } from "@nestjs/bullmq";
import { Queue, UnrecoverableError } from "bullmq";
import type { Job } from "bullmq";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { OrphanSweepService } from "../maintenance/orphan-sweep.service.js";
import type { SweepResult } from "../maintenance/orphan-sweep.service.js";
import { JOB, MAINTENANCE_QUEUE } from "../queue/queue.constants.js";
import { logCompleted, logFailed } from "./job-log.js";

const MAX_ROUNDS = 50; // 50 batches of 200: ten thousand orphans in one sweep is a bug to look at, not a thing to keep chewing through

@Processor(MAINTENANCE_QUEUE, { concurrency: 1 }) // maintenance is never in a hurry, and two sweeps at once would only race each other
export class MaintenanceProcessor extends WorkerHost {
  constructor(
    @InjectPinoLogger(MaintenanceProcessor.name) private readonly logger: PinoLogger,
    private readonly sweep: OrphanSweepService,
    @InjectQueue(MAINTENANCE_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  async process(job: Job<{ round?: number }>): Promise<SweepResult> {
    if (job.name !== JOB.sweepOrphans) throw new UnrecoverableError(`unknown job ${job.name}`);
    const result = await this.sweep.run();
    const round = job.data?.round ?? 0;
    // Interruptible at any point: one batch per job, and the job enqueues its own successor. A SIGTERM between two batches loses nothing.
    if (result.more && round < MAX_ROUNDS) {
      await this.queue.add(JOB.sweepOrphans, { round: round + 1 }, { jobId: `${job.id}-next`, attempts: 3 });
    }
    return result;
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

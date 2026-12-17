import { InjectQueue } from "@nestjs/bullmq";
import { Injectable, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SchedulerRegistry } from "@nestjs/schedule";
import { Queue } from "bullmq";
import { CronJob } from "cron";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { withTimeout } from "../common/with-timeout.js";
import { envMs } from "../config/queue.config.js";
import { JOB, MAINTENANCE_QUEUE, jobIds } from "../queue/queue.constants.js";

const SWEEP_DEFAULT = "0 3 * * 0"; // Sundays, 03:00
const TIME_ZONE = "Africa/Addis_Ababa"; // a container runs in UTC: without a zone "3 am" is 6 am in Addis, on the wrong side of the breakfast rush

// The clock ENQUEUES; the worker WORKS. A cron method that ran for twenty minutes would be a blocked event loop on a timer,
// and the sweep would get no retries and no failure record. As a job it gets both, like everything else.
//
// The job is registered here (SchedulerRegistry) instead of with @Cron(...) because the expression must come from SWEEP_CRON, and a
// decorator argument is read when the file loads, BEFORE ConfigModule has read .env. SWEEP_CRON="* * * * *" lets you watch it fire.
//
// THREE INSTANCES = THREE CLOCKS: every instance fires, so the jobId is derived from the SCHEDULED minute and the second and third
// add() calls are refused. It is a deduplication, not an election: good enough here, not a general distributed lock.
// SCHEDULER_ENABLED=false turns the clock off on an instance: Module 7's "one dedicated scheduler container".
@Injectable()
export class MaintenanceScheduler implements OnModuleInit {
  constructor(
    @InjectPinoLogger(MaintenanceScheduler.name) private readonly logger: PinoLogger,
    private readonly registry: SchedulerRegistry,
    private readonly config: ConfigService,
    @InjectQueue(MAINTENANCE_QUEUE) private readonly queue: Queue,
  ) {}

  onModuleInit(): void {
    if (this.config.get<string>("SCHEDULER_ENABLED") === "false") {
      this.logger.info("scheduler disabled on this instance (SCHEDULER_ENABLED=false)");
      return;
    }
    const expression = this.config.get<string>("SWEEP_CRON") || SWEEP_DEFAULT;
    const job = new CronJob(expression, () => void this.enqueueSweep(), null, false, TIME_ZONE);
    this.registry.addCronJob("sweep-orphans", job);
    job.start();
    this.logger.info({ expression, timeZone: TIME_ZONE, next: job.nextDate().toISO() }, "orphan sweep scheduled");
  }

  private async enqueueSweep(): Promise<void> {
    // Math.round: two instances whose clocks differ by a second still agree on the minute
    const minute = Math.round(Date.now() / 60_000);
    try {
      await withTimeout(
        this.queue.add(JOB.sweepOrphans, { round: 0 }, { jobId: jobIds.sweepOrphans(minute), attempts: 3 }),
        envMs(this.config.get<string>("QUEUE_ADD_TIMEOUT_MS"), 1_500),
        "queue.add",
      );
      this.logger.info({ minute }, "orphan sweep enqueued");
    } catch (error) {
      // nothing is lost: the next tick tries again. The log line is how somebody finds out.
      this.logger.error({ error: error instanceof Error ? error.message : String(error) }, "orphan sweep could not be enqueued");
    }
  }
}

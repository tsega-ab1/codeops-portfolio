import { InjectQueue } from "@nestjs/bullmq";
import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue } from "bullmq";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { envMs } from "../config/queue.config.js";
import { AI_QUEUE, MAINTENANCE_QUEUE, NOTIFICATIONS_QUEUE } from "../queue/queue.constants.js";

// The failure mode a queue introduces is SILENCE: a failed email used to be an error in the request log, and is now a job in a set
// nobody is looking at. This is the somebody: one line per queue per interval, and an ERROR while anything is in the failed set.
@Injectable()
export class QueueWatchService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private readonly queues: Queue[];

  constructor(
    @InjectPinoLogger(QueueWatchService.name) private readonly logger: PinoLogger,
    private readonly config: ConfigService,
    @InjectQueue(NOTIFICATIONS_QUEUE) notifications: Queue,
    @InjectQueue(AI_QUEUE) ai: Queue,
    @InjectQueue(MAINTENANCE_QUEUE) maintenance: Queue,
  ) {
    this.queues = [notifications, ai, maintenance];
  }

  onModuleInit(): void {
    this.timer = setInterval(() => void this.report(), envMs(this.config.get<string>("QUEUE_STATS_LOG_MS"), 30_000));
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async report(): Promise<void> {
    for (const queue of this.queues) {
      try {
        const counts = await queue.getJobCounts("waiting", "active", "delayed", "failed");
        const [oldest] = await queue.getJobs(["waiting"], 0, 0, true);
        const fields = { queue: queue.name, ...counts, oldestWaitingMs: oldest ? Date.now() - oldest.timestamp : 0 };
        if ((counts["failed"] ?? 0) > 0) this.logger.error(fields, "queue has FAILED jobs nobody has looked at: npm run jobs:failed");
        else this.logger.info(fields, "queue depth");
      } catch (error) {
        this.logger.warn({ queue: queue.name, error: error instanceof Error ? error.message : String(error) }, "cannot read the queue (is Redis down?)");
      }
    }
  }
}

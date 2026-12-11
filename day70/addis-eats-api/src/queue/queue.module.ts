import { BullModule } from "@nestjs/bullmq";
import { Global, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { envMs, redisConnection, redisUrl } from "../config/queue.config.js";
import { JobMarks } from "./job-marks.js";
import { RedisService } from "./redis.service.js";

// The fourth use of the one Redis: throttler counters (Day 63), the socket adapter (Day 66), the AI cache (Day 67), and now the queues.
// Every queue gets these defaults, so a job nobody configured still retries and still leaves its failures where a human can read them.
@Global()
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: redisConnection(redisUrl({ REDIS_URL: config.get<string>("REDIS_URL") })),
        defaultJobOptions: {
          attempts: 5,
          // 2s, 4s, 8s, 16s: a provider having a bad thirty seconds recovers; a fixed delay would hammer one having a bad hour.
          backoff: { type: "exponential", delay: envMs(config.get<string>("QUEUE_BACKOFF_MS"), 2_000) },
          removeOnComplete: 1_000, // keeps the last thousand: the dedupe by jobId lasts exactly as long as the job is kept
          removeOnFail: false, // deliberate: a failed job must be inspectable. Somebody has to look (see ops/queue-watch.service.ts)
        },
      }),
    }),
  ],
  providers: [RedisService, JobMarks],
  exports: [RedisService, JobMarks],
})
export class QueueModule {}

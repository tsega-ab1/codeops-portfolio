import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Redis } from "ioredis";
import { redisConnection, redisUrl } from "../config/queue.config.js";

// ONE plain Redis client, for the things that are not jobs (the idempotency marks). BullMQ opens its own connections for queues
// and workers. maxRetriesPerRequest 2: if Redis is down a command FAILS in a couple of seconds instead of hanging a job forever.
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger("Redis");
  private lastErrorAt = 0;
  readonly client: Redis;

  constructor(config: ConfigService) {
    this.client = new Redis({
      ...redisConnection(redisUrl({ REDIS_URL: config.get<string>("REDIS_URL") })),
      maxRetriesPerRequest: 2,
      connectTimeout: 5_000,
    });
    // Without a listener ioredis prints every reconnect attempt. One line per ten seconds is enough to know.
    this.client.on("error", (error: Error) => {
      const now = Date.now();
      if (now - this.lastErrorAt > 10_000) {
        this.lastErrorAt = now;
        this.logger.warn(`redis: ${error.message}`);
      }
    });
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}

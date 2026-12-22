import { Injectable } from "@nestjs/common";
import { RedisService } from "./redis.service.js";

// "Has this already been DONE?" written by the worker, kept in Redis so a restart cannot forget it.
// The in-memory SentLedger from Day 65 still exists and still guards one process; this is the memory that outlives it.
//   addis:done:order-confirmed:4821      once, ever (kept for 30 days: longer than any retry window)
// The queue promises AT LEAST ONCE. The mark is what turns that into "one email".
const PREFIX = "addis:done:";
const THIRTY_DAYS = 30 * 24 * 60 * 60;

@Injectable()
export class JobMarks {
  constructor(private readonly redis: RedisService) {}

  async has(key: string): Promise<boolean> {
    return (await this.redis.client.exists(PREFIX + key)) === 1;
  }

  async set(key: string): Promise<void> {
    await this.redis.client.set(PREFIX + key, new Date().toISOString(), "EX", THIRTY_DAYS);
  }
}

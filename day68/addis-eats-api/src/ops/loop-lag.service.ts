import { monitorEventLoopDelay } from "node:perf_hooks";
import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { envMs } from "../config/queue.config.js";

// Measure the block; do not guess at it. Handler duration (Day 60) says WHICH route is slow; loop lag says whether it is slowing EVERYONE.
//   p99 under 10 ms healthy | 50-200 ms something is blocking | over 1 s users are seeing it
@Injectable()
export class LoopLagService implements OnModuleInit, OnModuleDestroy {
  private readonly histogram = monitorEventLoopDelay({ resolution: 20 });
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectPinoLogger(LoopLagService.name) private readonly logger: PinoLogger,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    this.histogram.enable();
    this.timer = setInterval(() => this.report(), envMs(this.config.get<string>("LOOP_LAG_LOG_MS"), 10_000));
    this.timer.unref(); // a timer must never be the reason the process stays alive
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.histogram.disable();
  }

  private report(): void {
    const ms = (nanoseconds: number): number => +(nanoseconds / 1e6).toFixed(1);
    const fields = this.histogram.count > 0
      ? { loopMeanMs: ms(this.histogram.mean), loopP99Ms: ms(this.histogram.percentile(99)), loopMaxMs: ms(this.histogram.max) }
      : { loopMeanMs: 0, loopP99Ms: 0, loopMaxMs: 0 };
    this.histogram.reset();
    if (fields.loopP99Ms >= 200) this.logger.warn(fields, "event loop lag is high: something is computing on the request thread");
    else this.logger.info(fields, "event loop lag");
  }
}

import { Controller, Get, Query, ServiceUnavailableException } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { Public } from "../common/decorators/public.decorator.js";

const MAX_MS = 4_000; // under the 5 s global timeout
const MAX_WORKERS = 2; // a pool of two, not a thread per request
let running = 0;

const clamp = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, MAX_MS) : fallback;
};

// DEVELOPMENT ONLY (the module is not loaded in production), public on purpose so a terminal can call it without a token.
//   GET /api/v1/demo/block?ms=1500        computes on the event loop: EVERY other request waits (watch /health in another terminal)
//   GET /api/v1/demo/wait?ms=1500         waits (a timer): the loop is free, /health answers instantly
//   GET /api/v1/demo/block-worker?ms=1500 the same computing, on a worker thread: the loop stays free
@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller("demo")
export class ConcurrencyDemoController {
  @Get("block")
  block(@Query("ms") ms?: string): { via: string; ms: number; spins: number } {
    const wanted = clamp(ms, 1_000);
    const end = Date.now() + wanted;
    let spins = 0;
    while (Date.now() < end) spins += 1; // the whole server is here
    return { via: "event loop", ms: wanted, spins };
  }

  @Get("wait")
  async wait(@Query("ms") ms?: string): Promise<{ via: string; ms: number }> {
    const wanted = clamp(ms, 1_000);
    await new Promise((resolve) => setTimeout(resolve, wanted));
    return { via: "timer", ms: wanted };
  }

  @Get("block-worker")
  async blockWorker(@Query("ms") ms?: string): Promise<{ via: string; ms: number; spins: number }> {
    const wanted = clamp(ms, 1_000);
    if (running >= MAX_WORKERS) throw new ServiceUnavailableException("Both worker threads are busy: this is why a pool, or a queue, is the answer at any volume");
    running += 1;
    try {
      const spins = await new Promise<number>((resolve, reject) => {
        const worker = new Worker(join(__dirname, "cpu.worker.js"), { workerData: { ms: wanted } });
        worker.once("message", resolve);
        worker.once("error", reject);
        worker.once("exit", (code) => {
          if (code !== 0) reject(new Error(`worker exited ${code}`));
        });
      });
      return { via: "worker thread", ms: wanted, spins };
    } finally {
      running -= 1;
    }
  }
}

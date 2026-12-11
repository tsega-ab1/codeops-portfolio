import { Global, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { aiDriver, numberFrom } from "./ai.config.js";
import { AI } from "./ai.service.js";
import type { AiService } from "./ai.service.js";
import { BudgetedAiService, UsageMeter } from "./decorators/budgeted-ai.service.js";
import { CachingAiService } from "./decorators/caching-ai.service.js";
import { MeteredAiService } from "./decorators/metered-ai.service.js";
import { TimeoutAiService } from "./decorators/timeout-ai.service.js";
import { FakeAiService } from "./fake-ai.service.js";
import type { FakeMode } from "./fake-ai.service.js";
import { OpenAiService } from "./openai-ai.service.js";

@Global()
@Module({
  providers: [
    { provide: UsageMeter, useFactory: () => new UsageMeter() }, // built by hand: its clock is a constructor argument for tests, not something to inject
    // THE line that decides which AI is in use (the fifth time: repository, storage, mail, and now this).
    {
      provide: AI,
      inject: [ConfigService, UsageMeter],
      useFactory: (config: ConfigService, meter: UsageMeter): AiService => {
        const env = { NODE_ENV: config.get<string>("NODE_ENV"), AI_DRIVER: config.get<string>("AI_DRIVER") };
        const timeoutMs = numberFrom(config.get<string>("AI_TIMEOUT_MS"), 10_000);
        const driver: AiService =
          aiDriver(env) === "openai"
            ? new OpenAiService({
                apiKey: config.getOrThrow<string>("OPENAI_API_KEY"), // getOrThrow, not a default: no key, no boot
                model: config.getOrThrow<string>("OPENAI_MODEL"),
                baseUrl: config.get<string>("OPENAI_BASE_URL"),
                timeoutMs,
                maxRetries: 2,
              })
            : new FakeAiService({ mode: (config.get<string>("AI_FAKE_MODE") as FakeMode | undefined) ?? "normal", delayMs: numberFrom(config.get<string>("AI_FAKE_DELAY_MS"), 0) || undefined, streamDelayMs: numberFrom(config.get<string>("AI_FAKE_STREAM_DELAY_MS"), 0) || undefined });

        // outermost first: log it, refuse it if the day's budget is spent, answer it from the cache, and never wait forever
        return new MeteredAiService(
          new BudgetedAiService(new CachingAiService(new TimeoutAiService(driver, timeoutMs), { maxEntries: 500, ttlMs: 60 * 60_000 }), meter, numberFrom(config.get<string>("AI_DAILY_TOKEN_BUDGET"), 200_000)),
        );
      },
    },
  ],
  exports: [AI, UsageMeter],
})
export class AiModule {}

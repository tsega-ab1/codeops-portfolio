import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { join } from "node:path";
import { loadPrompt } from "../common/ai/prompt-loader.js";
import { AI_QUEUE } from "../queue/queue.constants.js";
import { SupportController } from "./support.controller.js";
import { InMemorySupportRepository, SUPPORT_REPOSITORY } from "./support.repository.js";
import { SupportService } from "./support.service.js";
import { TriageEnqueuer } from "./triage.enqueuer.js";
import { TRIAGE_PROMPT, TriageService } from "./triage.service.js";

@Module({
  imports: [BullModule.registerQueue({ name: AI_QUEUE })],
  controllers: [SupportController],
  providers: [
    { provide: SUPPORT_REPOSITORY, useClass: InMemorySupportRepository },
    // The prompt is a FILE, loaded at startup: a missing or empty file stops the app now, not at the first customer
    { provide: TRIAGE_PROMPT, useFactory: () => loadPrompt(join(__dirname, "prompts"), "triage.system.md") },
    TriageService,
    SupportService,
    TriageEnqueuer, // Day 67's TriageListener, replaced: the event now becomes a durable job (the worker is in jobs/)
  ],
  exports: [TriageService, SUPPORT_REPOSITORY], // the worker in JobsModule reads the message and saves the outcome
})
export class SupportModule {}

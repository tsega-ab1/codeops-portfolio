import { Module } from "@nestjs/common";
import { join } from "node:path";
import { loadPrompt } from "../common/ai/prompt-loader.js";
import { SupportController } from "./support.controller.js";
import { InMemorySupportRepository, SUPPORT_REPOSITORY } from "./support.repository.js";
import { SupportService, TriageListener } from "./support.service.js";
import { TRIAGE_PROMPT, TriageService } from "./triage.service.js";

@Module({
  controllers: [SupportController],
  providers: [
    { provide: SUPPORT_REPOSITORY, useClass: InMemorySupportRepository },
    // The prompt is a FILE, loaded at startup: a missing or empty file stops the app now, not at the first customer
    { provide: TRIAGE_PROMPT, useFactory: () => loadPrompt(join(__dirname, "prompts"), "triage.system.md") },
    TriageService,
    SupportService,
    TriageListener,
  ],
  exports: [TriageService],
})
export class SupportModule {}

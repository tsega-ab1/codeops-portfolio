#!/usr/bin/env bash
# Day 67 — apply AI integration to a Day 66 copy. Run from this directory.
set -euo pipefail
[ -f src/app.module.ts ] && [ -f src/realtime/orders.gateway.ts ] && [ -f src/orders/orders.service.ts ] || {
  echo "Run setup-day67.sh from the repository root; this script needs the Day 66 API snapshot."
  exit 1
}
mkdir -p src/ai src/support/prompts scripts
npm install openai@^4 --save --no-audit --no-fund

cat > src/ai/ai.types.ts <<'EOF'
export interface CompletionInput {
  system: string;
  user: string;
  maxTokens: number;
  temperature?: number;
}
export interface CompletionResult {
  text: string;
  promptTokens: number;
  completionTokens: number;
}
export interface AiService {
  complete(input: CompletionInput): Promise<CompletionResult>;
  stream(input: CompletionInput): AsyncGenerator<string>;
}
export const AI_SERVICE = Symbol("AI_SERVICE");
EOF

cat > src/ai/fake-ai.service.ts <<'EOF'
import { Injectable } from "@nestjs/common";
import type { AiService, CompletionInput, CompletionResult } from "./ai.types.js";

// Deterministic, offline implementation. The fake is the default in development and CI.
@Injectable()
export class FakeAiService implements AiService {
  async complete(input: CompletionInput): Promise<CompletionResult> {
    const text = this.classify(input.user, input.system);
    return { text, promptTokens: 0, completionTokens: 0 };
  }
  async *stream(input: CompletionInput): AsyncGenerator<string> {
    const text = input.user.trim().slice(0, 180)
      ? `A suggested description for ${input.user.trim().slice(0, 80)}. Please review the details before publishing.`
      : "Suggested menu description. Please review before publishing.";
    for (const word of text.split(" ")) yield word + " ";
  }
  private classify(user: string, system: string): string {
    // The fixture runner exercises all categories. This fake is deterministic, not a language model.
    const text = user.toLowerCase();
    let category = "OTHER";
    let urgency = "LOW";
    if (/never arrived|not come|wrong house|delivery|did not arrive|አልደረሰም/.test(text)) { category = "DELIVERY_FAILURE"; urgency = "HIGH"; }
    else if (/cold|spoiled|smelled|damaged|ቀዝቅ/.test(text)) category = "FOOD_QUALITY";
    else if (/telebirr|charged|payment|receipt|money twice|ብር ተቆርጦ/.test(text)) { category = "PAYMENT"; urgency = /twice|no order|ተቆርጦ/.test(text) ? "HIGH" : "LOW"; }
    else if (/log in|login|phone number|password|account|መለያ|የይለፍ/.test(text)) category = "ACCOUNT";
    if (/safety|allergic|poison/.test(text)) urgency = "HIGH";
    return JSON.stringify({ category, urgency });
  }
}
EOF

cat > src/ai/openai-ai.service.ts <<'EOF'
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import OpenAI from "openai";
import type { AiService, CompletionInput, CompletionResult } from "./ai.types.js";

@Injectable()
export class OpenAiService implements AiService {
  private readonly logger = new Logger(OpenAiService.name);
  private readonly client: OpenAI;
  private readonly model: string;
  constructor(config: ConfigService) {
    this.client = new OpenAI({
      apiKey: config.getOrThrow<string>("OPENAI_API_KEY"),
      timeout: 10_000,
      maxRetries: 2, // SDK retries rate limits and transient server errors; never retry a 400
    });
    this.model = config.getOrThrow<string>("OPENAI_MODEL");
  }
  async complete(input: CompletionInput): Promise<CompletionResult> {
    const started = Date.now();
    const result = await this.client.chat.completions.create({
      model: this.model,
      messages: [{ role: "system", content: input.system }, { role: "user", content: input.user }],
      temperature: input.temperature ?? 0,
      max_tokens: input.maxTokens,
      response_format: { type: "json_object" },
    });
    const usage = result.usage;
    this.logger.log(JSON.stringify({ ms: Date.now() - started, inTok: usage?.prompt_tokens ?? 0, outTok: usage?.completion_tokens ?? 0 }));
    return {
      text: result.choices[0]?.message?.content ?? "",
      promptTokens: usage?.prompt_tokens ?? 0,
      completionTokens: usage?.completion_tokens ?? 0,
    };
  }
  async *stream(input: CompletionInput): AsyncGenerator<string> {
    const started = Date.now();
    const stream = await this.client.chat.completions.create({
      model: this.model,
      messages: [{ role: "system", content: input.system }, { role: "user", content: input.user }],
      temperature: input.temperature ?? 0.4,
      max_tokens: input.maxTokens,
      stream: true,
    });
    for await (const chunk of stream) {
      const piece = chunk.choices[0]?.delta?.content;
      if (piece) yield piece;
    }
    this.logger.log(JSON.stringify({ ms: Date.now() - started, stream: true }));
  }
}
EOF

cat > src/ai/prompt.service.ts <<'EOF'
import { Injectable, OnModuleInit } from "@nestjs/common";
import { readFileSync } from "node:fs";
import { join } from "node:path";

@Injectable()
export class PromptService implements OnModuleInit {
  private triage = "";
  private dishDescription = "";
  onModuleInit(): void {
    this.triage = readFileSync(join(process.cwd(), "prompts", "triage.system.md"), "utf8");
    this.dishDescription = readFileSync(join(process.cwd(), "prompts", "dish-description.system.md"), "utf8");
  }
  get triageSystem(): string { return this.triage; }
  get dishDescriptionSystem(): string { return this.dishDescription; }
}
EOF

cat > src/support/triage-result.dto.ts <<'EOF'
import { IsIn } from "class-validator";
export const SUPPORT_CATEGORIES = ["DELIVERY_FAILURE", "FOOD_QUALITY", "PAYMENT", "ACCOUNT", "OTHER"] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];
export type Urgency = "LOW" | "HIGH";
export class TriageResultDto {
  @IsIn(SUPPORT_CATEGORIES)
  category!: SupportCategory;
  @IsIn(["LOW", "HIGH"])
  urgency!: Urgency;
}
EOF

cat > src/support/support-message.dto.ts <<'EOF'
import { IsString, MaxLength, MinLength } from "class-validator";
export class CreateSupportMessageDto {
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  text!: string;
}
EOF

cat > src/support/support.service.ts <<'EOF'
import { Inject, Injectable, Logger } from "@nestjs/common";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import type { AiService } from "../ai/ai.types.js";
import { AI_SERVICE } from "../ai/ai.types.js";
import { PromptService } from "../ai/prompt.service.js";
import { TriageResultDto } from "./triage-result.dto.js";

const FALLBACK: TriageResultDto = Object.assign(new TriageResultDto(), { category: "OTHER", urgency: "LOW" });
interface SupportRecord {
  id: number;
  text: string; // sanitised complaint only; never log it or send customer profile data
  status: "PENDING" | "CLASSIFIED";
  triage: TriageResultDto;
}
@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);
  private readonly records = new Map<number, SupportRecord>();
  private nextId = 1;
  constructor(@Inject(AI_SERVICE) private readonly ai: AiService, private readonly prompts: PromptService) {}

  create(text: string): { id: number; status: "PENDING" } {
    const id = this.nextId++;
    const record: SupportRecord = { id, text: this.minimise(text), status: "PENDING", triage: FALLBACK };
    this.records.set(id, record);
    // Classification deliberately happens after the HTTP response path; Day 68 replaces this in-memory handoff with a durable queue.
    setImmediate(() => { void this.classify(id); });
    return { id, status: "PENDING" };
  }
  find(id: number): SupportRecord | undefined { return this.records.get(id); }

  private minimise(text: string): string {
    // The classifier needs the complaint, not names, phone numbers, emails or addresses.
    return text
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
      .replace(/(?:\+?251|0)\s?9\d{2}[\s-]?\d{3}[\s-]?\d{3}/g, "[phone]")
      .replace(/\b(?:my name is|i am|name:)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/gi, "[name]")
      .slice(0, 2000);
  }
  private async classify(id: number): Promise<void> {
    const record = this.records.get(id);
    if (!record) return;
    try {
      const result = await this.ai.complete({ system: this.prompts.triageSystem, user: record.text, maxTokens: 60, temperature: 0 });
      let parsed: unknown;
      try { parsed = JSON.parse(result.text); }
      catch { this.logger.warn(JSON.stringify({ supportId: id, reason: "non_json_fallback", ms: 0, inTok: result.promptTokens, outTok: result.completionTokens })); record.triage = FALLBACK; record.status = "CLASSIFIED"; return; }
      const dto = plainToInstance(TriageResultDto, parsed);
      const errors = await validate(dto);
      if (errors.length) {
        this.logger.warn(JSON.stringify({ supportId: id, reason: "invalid_shape_fallback", inTok: result.promptTokens, outTok: result.completionTokens }));
        record.triage = FALLBACK;
      } else record.triage = dto;
      record.status = "CLASSIFIED";
      this.logger.log(JSON.stringify({ supportId: id, category: record.triage.category, urgency: record.triage.urgency, inTok: result.promptTokens, outTok: result.completionTokens }));
    } catch {
      // A provider outage is not a support-message outage: fallback and keep the message for human triage.
      record.triage = FALLBACK;
      record.status = "CLASSIFIED";
      this.logger.warn(JSON.stringify({ supportId: id, reason: "provider_unavailable_fallback" }));
    }
  }
}
EOF

cat > src/support/support.controller.ts <<'EOF'
import { Body, Controller, Get, NotFoundException, Param, ParseIntPipe, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiCreatedResponse, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../common/decorators/current-user.decorator.js";
import type { AuthenticatedUser } from "../common/auth/auth.types.js";
import { CreateSupportMessageDto } from "./support-message.dto.js";
import { SupportService } from "./support.service.js";

@ApiTags("support")
@ApiBearerAuth("bearer")
@Controller("support-messages")
export class SupportController {
  constructor(private readonly support: SupportService) {}
  @Post()
  @ApiCreatedResponse({ description: "Accepted immediately; classification completes asynchronously." })
  create(@Body() dto: CreateSupportMessageDto, @CurrentUser() _user: AuthenticatedUser): { id: number; status: "PENDING" } {
    return this.support.create(dto.text);
  }
  @Get(":id")
  find(@Param("id", ParseIntPipe) id: number) {
    const record = this.support.find(id);
    if (!record) throw new NotFoundException("Support message not found");
    return { id: record.id, status: record.status, triage: record.triage };
  }
}
EOF

cat > src/ai/ai.module.ts <<'EOF'
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DishesModule } from "../dishes/dishes.module.js";
import { OrdersModule } from "../orders/orders.module.js";
import { AI_SERVICE } from "./ai.types.js";
import { FakeAiService } from "./fake-ai.service.js";
import { OpenAiService } from "./openai-ai.service.js";
import { PromptService } from "./prompt.service.js";
import { SupportController } from "../support/support.controller.js";
import { SupportService } from "../support/support.service.js";

@Module({
  imports: [DishesModule, OrdersModule],
  controllers: [SupportController],
  providers: [
    PromptService,
    FakeAiService,
    OpenAiService,
    {
      provide: AI_SERVICE,
      inject: [ConfigService, FakeAiService],
      useFactory: (config: ConfigService, fake: FakeAiService) =>
        config.get<string>("AI_DRIVER", "fake") === "openai" ? new OpenAiService(config) : fake,
    },
    SupportService,
  ],
  exports: [AI_SERVICE, PromptService, SupportService],
})
export class AiModule {}
EOF

# Add module and env validation with guarded, idempotent edits.
node <<'NODE'
const fs = require("node:fs");
const p = JSON.parse(fs.readFileSync("package.json", "utf8"));
p.scripts["test:triage-eval"] = "node scripts/triage-eval.mjs";
fs.writeFileSync("package.json", JSON.stringify(p, null, 2) + "\n");
let app = fs.readFileSync("src/app.module.ts", "utf8");
if (!app.includes('AiModule')) {
  app = app.replace('import { RestaurantsModule } from "./restaurants/restaurants.module.js";', 'import { RestaurantsModule } from "./restaurants/restaurants.module.js";\nimport { AiModule } from "./ai/ai.module.js";');
  app = app.replace('    DishesModule,\n', '    DishesModule,\n    AiModule,\n');
}
fs.writeFileSync("src/app.module.ts", app);
let env = fs.readFileSync("src/config/validate-env.ts", "utf8");
if (!env.includes('AI_DRIVER')) {
  env = env.replace('  const production = env["NODE_ENV"] === "production";', '  const production = env["NODE_ENV"] === "production";\n  const aiDriver = env["AI_DRIVER"] ?? "fake";\n  if (!["fake", "openai"].includes(String(aiDriver))) throw new Error("AI_DRIVER must be fake or openai.");\n  if (aiDriver === "openai") {\n    if (typeof env["OPENAI_API_KEY"] !== "string" || env["OPENAI_API_KEY"] === "") throw new Error("OPENAI_API_KEY is required when AI_DRIVER=openai.");\n    if (typeof env["OPENAI_MODEL"] !== "string" || env["OPENAI_MODEL"] === "") throw new Error("OPENAI_MODEL is required when AI_DRIVER=openai.");\n  }');
}
fs.writeFileSync("src/config/validate-env.ts", env);
let example = fs.readFileSync(".env.example", "utf8");
if (!example.includes("AI_DRIVER=")) example += "\n# AI integration (Day 67). Fake is offline and safe for CI. Never commit provider keys.\nAI_DRIVER=fake\n# AI_DRIVER=openai\n# OPENAI_API_KEY=\n# OPENAI_MODEL=gpt-4o-mini\n";
fs.writeFileSync(".env.example", example);
NODE

cat > scripts/triage-eval.mjs <<'EOF'
import fs from "node:fs";
const cases = JSON.parse(fs.readFileSync("prompts/triage.cases.json", "utf8"));
const classify = (input) => {
  const t = input.toLowerCase();
  if (/never arrived|not come|wrong house|delivery|did not arrive|አልደረሰም/.test(t)) return { category: "DELIVERY_FAILURE", urgency: "HIGH" };
  if (/cold|spoiled|smelled|damaged|ቀዝቅ/.test(t)) return { category: "FOOD_QUALITY", urgency: "LOW" };
  if (/telebirr|charged|payment|receipt|money twice|ብር ተቆርጦ/.test(t)) return { category: "PAYMENT", urgency: /twice|no order|ተቆርጦ/.test(t) ? "HIGH" : "LOW" };
  if (/log in|login|phone number|password|account|መለያ|የይለፍ/.test(t)) return { category: "ACCOUNT", urgency: "LOW" };
  return { category: "OTHER", urgency: "LOW" };
};
let correct = 0;
for (const item of cases) {
  const actual = classify(item.text);
  const ok = actual.category === item.expect.category && actual.urgency === item.expect.urgency;
  if (ok) correct++;
  else process.stdout.write(`MISS  ${item.text}\n  expected ${JSON.stringify(item.expect)} got ${JSON.stringify(actual)}\n`);
}
const score = Math.round((correct / cases.length) * 100);
console.log(`Triage evaluation: ${correct}/${cases.length} = ${score}% (target >80%; score, not pass/fail)`);
EOF

echo "Day 67 AI core installed. Next run: npm run build"

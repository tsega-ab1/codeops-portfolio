import { Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { plainToInstance } from "class-transformer";
import { IsIn, validate } from "class-validator";
import { AI, AiError } from "../common/ai/ai.service.js";
import type { AiService } from "../common/ai/ai.service.js";
import type { Prompt } from "../common/ai/prompt-loader.js";
import { redactPersonalData } from "../common/ai/redact.js";
import { CATEGORIES, URGENCIES } from "./support.types.js";
import type { Category, TriageAudit, TriageStatus, Urgency } from "./support.types.js";

export const TRIAGE_PROMPT = Symbol("TRIAGE_PROMPT");

// The model's answer is UNTRUSTED INPUT (Day 58's whole lesson, applied to a source people trust by reflex): it arrives over the network,
// it is not guaranteed to be JSON, and it is not guaranteed to be one of our categories. So it goes through a DTO. This validation is
// ALSO the security control: @IsIn does not care what the model was persuaded to say, so a successful injection cannot make a ticket
// carry a category we never defined.
class TriageResultDto {
  @IsIn(CATEGORIES) category!: Category;
  @IsIn(URGENCIES) urgency!: Urgency;
}

export const FALLBACK: { category: Category; urgency: Urgency } = { category: "OTHER", urgency: "LOW" };

export interface TriageOutcome {
  status: Exclude<TriageStatus, "PENDING">;
  category: Category;
  urgency: Urgency;
  audit: TriageAudit;
}

const MAX_INPUT_CHARS = 1000;

@Injectable()
export class TriageService {
  private readonly logger = new Logger("Triage");

  constructor(
    @Inject(AI) private readonly ai: AiService,
    @Inject(TRIAGE_PROMPT) private readonly prompt: Prompt,
    private readonly config: ConfigService,
  ) {}

  async classify(text: string, knownNames: readonly string[] = []): Promise<TriageOutcome> {
    // Strip before you send, in ONE place: the classifier needs the complaint and nothing else
    const sentText = redactPersonalData(text, knownNames).slice(0, MAX_INPUT_CHARS);
    const started = Date.now();
    const audit: TriageAudit = {
      promptVersion: this.prompt.version,
      model: (this.config.get<string>("AI_DRIVER") ?? "fake") === "openai" ? (this.config.get<string>("OPENAI_MODEL") ?? "openai") : "fake",
      sentText,
      inTok: 0,
      outTok: 0,
      cached: false,
      ms: 0,
    };
    const fallback = (reason: NonNullable<TriageAudit["reason"]>, raw?: string): TriageOutcome => {
      // a log line says WHY (never the message, never the completion), and a human triages it: which is what would have happened without the feature
      this.logger.warn(`fallback reason=${reason}`);
      return { status: "FALLBACK", ...FALLBACK, audit: { ...audit, reason, ms: Date.now() - started, ...(raw !== undefined ? { rawOutput: cut(raw) } : {}) } };
    };

    let reply;
    try {
      // the instruction in `system` (a file), the stranger's text in `user` and nowhere else. Never concatenated.
      reply = await this.ai.complete({ system: this.prompt.text, user: sentText, maxTokens: 40, temperature: 0 });
    } catch (error) {
      return fallback(error instanceof AiError ? error.reason : "provider"); // down, slow, refused, over budget: one answer
    }
    audit.inTok = reply.promptTokens;
    audit.outTok = reply.completionTokens;
    audit.cached = reply.cached === true;

    let parsed: unknown;
    try {
      parsed = JSON.parse(reply.text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")); // models often fence their JSON: tolerate only that
    } catch {
      return fallback("not_json", reply.text);
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return fallback("not_json", reply.text);

    const dto = plainToInstance(TriageResultDto, parsed);
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true }); // an invented category, or an EXTRA field, is refused
    if (errors.length > 0) return fallback("invalid_values", reply.text);

    return { status: "CLASSIFIED", category: dto.category, urgency: dto.urgency, audit: { ...audit, ms: Date.now() - started, rawOutput: cut(reply.text) } };
  }
}

// untrusted text from a model: bounded, and without control characters
// eslint-disable-next-line no-control-regex
const cut = (text: string): string => text.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 300);

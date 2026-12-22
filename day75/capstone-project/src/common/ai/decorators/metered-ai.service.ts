import { Logger } from "@nestjs/common";
import { AiError } from "../ai.service.js";
import type { AiService, CompletionInput, CompletionResult } from "../ai.service.js";
import { estimateTokens } from "../estimate-tokens.js";

// Cost you can READ instead of guess: every call logs its latency and both token counts (the only way to know what a feature costs
// before the invoice does). It NEVER logs the customer's message and NEVER logs the completion.
export class MeteredAiService implements AiService {
  private readonly logger = new Logger("AI");

  constructor(private readonly inner: AiService) {}

  async complete(input: CompletionInput): Promise<CompletionResult> {
    const started = Date.now();
    try {
      const result = await this.inner.complete(input);
      this.logger.log(`complete ms=${Date.now() - started} inTok=${result.promptTokens} outTok=${result.completionTokens} cached=${result.cached === true}`);
      return result;
    } catch (error) {
      const reason = error instanceof AiError ? error.reason : "unknown";
      this.logger.warn(`complete failed ms=${Date.now() - started} reason=${reason}`);
      throw error;
    }
  }

  async *stream(input: CompletionInput, signal?: AbortSignal): AsyncIterable<string> {
    const started = Date.now();
    let outTok = 0;
    let outcome = "done";
    try {
      for await (const piece of this.inner.stream(input, signal)) {
        outTok += estimateTokens(piece);
        yield piece;
      }
      if (signal?.aborted) outcome = "cancelled";
    } catch (error) {
      outcome = error instanceof AiError ? `failed:${error.reason}` : "failed:unknown";
      throw error;
    } finally {
      this.logger.log(`stream ms=${Date.now() - started} inTok~${estimateTokens(input.system) + estimateTokens(input.user)} outTok~${outTok} outcome=${outcome}`);
    }
  }
}

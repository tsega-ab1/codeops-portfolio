import { AiBudgetExceededError } from "../ai.service.js";
import { estimateTokens } from "../estimate-tokens.js";
import type { AiService, CompletionInput, CompletionResult } from "../ai.service.js";

// Tokens spent today (UTC). In memory: a restart forgets it, and a counter in Redis replaces it in Module 7.
export class UsageMeter {
  private day = "";
  private tokens = 0;

  constructor(private readonly clock: () => Date = () => new Date()) {}

  add(tokens: number): void {
    this.roll();
    this.tokens += tokens;
  }
  used(): number {
    this.roll();
    return this.tokens;
  }
  private roll(): void {
    const today = this.clock().toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.tokens = 0;
    }
  }
}

// FAIL CLOSED. When the day's budget is spent the call is refused (and the caller falls back), never retried blindly: every attempt is a charge.
export class BudgetedAiService implements AiService {
  constructor(
    private readonly inner: AiService,
    private readonly meter: UsageMeter,
    private readonly dailyTokens: number,
  ) {}

  async complete(input: CompletionInput): Promise<CompletionResult> {
    if (this.meter.used() >= this.dailyTokens) throw new AiBudgetExceededError();
    const result = await this.inner.complete(input);
    this.meter.add(result.promptTokens + result.completionTokens);
    return result;
  }

  async *stream(input: CompletionInput, signal?: AbortSignal): AsyncIterable<string> {
    if (this.meter.used() >= this.dailyTokens) throw new AiBudgetExceededError();
    this.meter.add(estimateTokens(input.system) + estimateTokens(input.user));
    for await (const piece of this.inner.stream(input, signal)) {
      this.meter.add(estimateTokens(piece)); // a stream carries no usage block: estimate as it goes
      yield piece;
    }
  }
}

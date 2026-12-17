// The fifth time this module: an interface, a fake that needs no key, a real implementation, one provider entry.
// What the interface does NOT expose: a model name, a provider, a message array. Everything vendor-specific lives in the implementation,
// so swapping OpenAI for a locally hosted model is one provider line.
export const AI = Symbol("AI");

export interface CompletionInput {
  system: string; // the instruction: written by US, in a file, at build time
  user: string; // the text to work on: untrusted, from a stranger, at runtime. NEVER concatenated into `system`
  maxTokens: number; // the ceiling on the reply: without it a runaway completion bills you for two thousand tokens of apology
  temperature?: number; // 0 by default: a backend endpoint must behave the same way twice (and even then it is not perfectly deterministic)
}

export interface CompletionResult {
  text: string;
  promptTokens: number; // carried in the result so EVERY call site reports its cost without asking
  completionTokens: number;
  cached?: boolean;
}

export interface AiService {
  complete(input: CompletionInput): Promise<CompletionResult>;
  // Prose only. You cannot validate a stream until it ends, so do not stream JSON you intend to parse.
  stream(input: CompletionInput, signal?: AbortSignal): AsyncIterable<string>;
}

// Failures the caller can tell apart (and map to ONE answer: the fallback). None of them ever contains the prompt, the completion or the key.
export class AiError extends Error {
  constructor(message: string, public readonly reason: "timeout" | "budget" | "provider") {
    super(message);
    this.name = "AiError";
  }
}
export class AiTimeoutError extends AiError {
  constructor(ms: number) {
    super(`The AI call took longer than ${ms} ms`, "timeout");
    this.name = "AiTimeoutError";
  }
}
export class AiBudgetExceededError extends AiError {
  constructor() {
    super("The daily AI token budget is used up", "budget");
    this.name = "AiBudgetExceededError";
  }
}
export class AiProviderError extends AiError {
  constructor(public readonly status: number | undefined) {
    super(`The AI provider failed${status ? ` (HTTP ${status})` : ""}`, "provider");
    this.name = "AiProviderError";
  }
}

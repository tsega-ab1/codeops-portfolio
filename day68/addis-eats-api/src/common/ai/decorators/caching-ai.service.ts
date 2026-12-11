import { createHash } from "node:crypto";
import type { AiService, CompletionInput, CompletionResult } from "../ai.service.js";

export interface CacheOptions {
  maxEntries: number;
  ttlMs: number;
}

// The same input at temperature 0 should give the same answer, so key a cache on a hash of the WHOLE input (system, user, limits).
// This is what turns "generate on every page view" (eight dollars per thousand orders) into "generate once" (a tenth of a cent).
// A Map proves the pattern; Redis replaces it in Module 7. The key is a hash, so the cache never holds a customer's words as a key.
export class CachingAiService implements AiService {
  private readonly entries = new Map<string, { at: number; result: CompletionResult }>();
  private readonly inFlight = new Map<string, Promise<CompletionResult>>();

  constructor(
    private readonly inner: AiService,
    private readonly options: CacheOptions,
    private readonly now: () => number = Date.now,
  ) {}

  async complete(input: CompletionInput): Promise<CompletionResult> {
    if ((input.temperature ?? 0) !== 0) return this.inner.complete(input); // varied output is the point: do not cache it
    const key = createHash("sha256").update(JSON.stringify([input.system, input.user, input.maxTokens])).digest("hex");

    const hit = this.entries.get(key);
    if (hit && this.now() - hit.at < this.options.ttlMs) return { ...hit.result, promptTokens: 0, completionTokens: 0, cached: true }; // a hit costs nothing

    const pending = this.inFlight.get(key); // two identical calls at once make ONE provider call
    if (pending) return { ...(await pending), promptTokens: 0, completionTokens: 0, cached: true };

    const call = this.inner.complete(input);
    this.inFlight.set(key, call);
    try {
      const result = await call;
      this.entries.set(key, { at: this.now(), result });
      if (this.entries.size > this.options.maxEntries) this.entries.delete(this.entries.keys().next().value as string); // oldest out
      return result;
    } finally {
      this.inFlight.delete(key);
    }
  }

  stream(input: CompletionInput, signal?: AbortSignal): AsyncIterable<string> {
    return this.inner.stream(input, signal);
  }
}

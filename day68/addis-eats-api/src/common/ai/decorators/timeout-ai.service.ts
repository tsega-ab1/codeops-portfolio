import { AiTimeoutError } from "../ai.service.js";
import type { AiService, CompletionInput, CompletionResult } from "../ai.service.js";

// Day 59's timeout, applied to the least reliable dependency in the API. Without it a provider that hangs hangs YOU.
export class TimeoutAiService implements AiService {
  constructor(
    private readonly inner: AiService,
    private readonly ms: number,
  ) {}

  complete(input: CompletionInput): Promise<CompletionResult> {
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new AiTimeoutError(this.ms)), this.ms);
    });
    return Promise.race([this.inner.complete(input), deadline]).finally(() => clearTimeout(timer));
  }

  stream(input: CompletionInput, signal?: AbortSignal): AsyncIterable<string> {
    return this.inner.stream(input, signal); // the provider client has its own timeout, and a stream's total time is not bounded by design
  }
}

import OpenAI from "openai";
import { estimateTokens } from "./estimate-tokens.js";
import { AiProviderError, AiTimeoutError } from "./ai.service.js";
import type { AiService, CompletionInput, CompletionResult } from "./ai.service.js";

export interface OpenAiOptions {
  apiKey: string;
  model: string;
  baseUrl?: string; // any OpenAI-compatible server: a locally hosted model, or a test double
  timeoutMs: number; // never wait forever
  maxRetries: number; // the SDK retries 429, 5xx, 408 and connection errors with a backoff; NEVER a 400 (the request is wrong and stays wrong). Each retry is a fresh charge.
}

// Every vendor-specific word lives HERE. The key never leaves the server: every call goes through this backend, which is where the rate
// limit, the budget and the audit log live.
export class OpenAiService implements AiService {
  private readonly client: OpenAI;

  constructor(private readonly options: OpenAiOptions) {
    this.client = new OpenAI({ apiKey: options.apiKey, baseURL: options.baseUrl, timeout: options.timeoutMs, maxRetries: options.maxRetries });
  }

  async complete(input: CompletionInput): Promise<CompletionResult> {
    try {
      const response = await this.client.chat.completions.create({
        model: this.options.model,
        messages: [
          { role: "system", content: input.system }, // our instruction
          { role: "user", content: input.user }, // their text, on its own, in its own role
        ],
        temperature: input.temperature ?? 0,
        max_tokens: input.maxTokens,
      });
      const text = response.choices[0]?.message?.content ?? "";
      return {
        text,
        promptTokens: response.usage?.prompt_tokens ?? estimateTokens(input.system) + estimateTokens(input.user),
        completionTokens: response.usage?.completion_tokens ?? estimateTokens(text),
      };
    } catch (error) {
      throw toAiError(error);
    }
  }

  async *stream(input: CompletionInput, signal?: AbortSignal): AsyncIterable<string> {
    try {
      const stream = await this.client.chat.completions.create(
        {
          model: this.options.model,
          messages: [
            { role: "system", content: input.system },
            { role: "user", content: input.user },
          ],
          temperature: input.temperature ?? 0,
          max_tokens: input.maxTokens,
          stream: true,
        },
        { signal },
      );
      for await (const chunk of stream) {
        const piece = chunk.choices[0]?.delta?.content;
        if (piece) yield piece;
      }
    } catch (error) {
      if (signal?.aborted) return; // the client left: not a failure
      throw toAiError(error);
    }
  }
}

// Map the SDK's errors to ours, and drop everything else: an SDK error can carry request details, and none of that belongs in a log
function toAiError(error: unknown): Error {
  if (error instanceof OpenAI.APIConnectionTimeoutError) return new AiTimeoutError(0);
  if (error instanceof OpenAI.APIError) return new AiProviderError(error.status);
  return new AiProviderError(undefined);
}

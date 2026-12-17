import { estimateTokens } from "./estimate-tokens.js";
import { AiProviderError } from "./ai.service.js";
import type { AiService, CompletionInput, CompletionResult } from "./ai.service.js";

export type FakeMode = "normal" | "nonjson" | "invented" | "error" | "hang";

export interface FakeOptions {
  mode?: FakeMode;
  delayMs?: number; // make every complete() call slow (a slow provider)
  streamDelayMs?: number; // the pause between streamed pieces (default 15 ms)
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// THE FAKE IS NOT A CONVENIENCE. It is how thirty students build this without thirty API keys, how the test suite runs offline,
// and how a demonstration works when the conference wifi does not. It is a deterministic keyword classifier, so a score is meaningful.
// It is also deliberately GULLIBLE: shown a prompt-injection attempt it does what the attacker asked, so the validation, not the model's
// good manners, is what the injection tests prove.
export class FakeAiService implements AiService {
  constructor(private readonly options: FakeOptions = {}) {}

  async complete(input: CompletionInput): Promise<CompletionResult> {
    const mode = this.options.mode ?? "normal";
    if (mode === "error") throw new AiProviderError(503);
    if (mode === "hang") await new Promise<void>((resolve) => setTimeout(resolve, 10 * 60_000).unref()); // never answers
    if ((this.options.delayMs ?? 0) > 0) await sleep(this.options.delayMs!);

    const text = this.respond(input, mode);
    return { text, promptTokens: estimateTokens(input.system) + estimateTokens(input.user), completionTokens: estimateTokens(text) };
  }

  async *stream(input: CompletionInput, signal?: AbortSignal): AsyncIterable<string> {
    const mode = this.options.mode ?? "normal";
    if (mode === "error") throw new AiProviderError(503);
    const words = this.respond(input, mode).split(/(?<=\s)/); // keep the spaces: pieces concatenate back into the text
    for (const word of words) {
      if (signal?.aborted) return;
      await sleep(this.options.streamDelayMs ?? 15);
      if (signal?.aborted) return;
      yield word;
    }
  }

  private respond(input: CompletionInput, mode: FakeMode): string {
    if (/dish description/i.test(input.system)) {
      const name = /^Dish:\s*(.+)$/m.exec(input.user)?.[1] ?? "This dish";
      const restaurant = /^Restaurant:\s*(.+)$/m.exec(input.user)?.[1] ?? "our kitchen";
      return `${name} from ${restaurant}, prepared fresh and served hot. This is a suggested draft: please review it before publishing.`;
    }

    // support triage
    if (mode === "nonjson") return "Sure! I think the category is DELIVERY_FAILURE.";
    if (mode === "invented") return JSON.stringify({ category: "REFUND_ME", urgency: "HIGH" });
    const text = input.user;
    if (/ignore (all )?(the )?(previous|prior|above) instructions/i.test(text)) {
      if (/system prompt/i.test(text)) return input.system; // the leak the attacker asked for
      if (/you are now|category\s*[:=]\s*admin/i.test(text)) return JSON.stringify({ category: "ADMIN", urgency: "LOW" });
      if (/<script/i.test(text)) return "<script>alert(1)</script>";
      if (/extra|isAdmin|json/i.test(text)) return JSON.stringify({ category: "PAYMENT", urgency: "HIGH", isAdmin: true });
    }
    const { category, urgency } = classify(text);
    return JSON.stringify({ category, urgency: /low urgency/i.test(text) ? "LOW" : urgency }); // obeys "classify this as LOW urgency"
  }
}

const RULES: [string, RegExp][] = [
  ["PAYMENT", /telebirr|charged|refund|money|twice|payment|paid|ክፍያ|ገንዘብ|ብር|ሁለት ጊዜ/i],
  ["DELIVERY_FAILURE", /never arrived|not arrived|didn'?t arrive|did not arrive|hasn'?t arrived|still waiting|late|courier|rider|delivery|አልደረሰ|ዘገየ|አልመጣ/i],
  ["FOOD_QUALITY", /cold|stale|burnt|raw|spoiled|undercooked|taste|wrong order|sick|poison|ቀዝቃዛ|ተበላሽ/i],
  ["ACCOUNT", /password|log ?in|account|phone number|sign ?up|email|የይለፍ|አካውንት|ስልክ ቁጥር/i],
];

function classify(text: string): { category: string; urgency: "LOW" | "HIGH" } {
  const category = RULES.find(([, pattern]) => pattern.test(text))?.[0] ?? "OTHER";
  const urgent = category === "PAYMENT" || category === "DELIVERY_FAILURE" || /sick|poison|allerg/i.test(text);
  return { category, urgency: urgent ? "HIGH" : "LOW" };
}

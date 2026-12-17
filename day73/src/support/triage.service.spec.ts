import type { ConfigService } from "@nestjs/config";
import { AiBudgetExceededError, AiProviderError, AiTimeoutError } from "../common/ai/ai.service.js";
import type { AiService, CompletionInput } from "../common/ai/ai.service.js";
import { FakeAiService } from "../common/ai/fake-ai.service.js";
import type { Prompt } from "../common/ai/prompt-loader.js";
import { loadPrompt } from "../common/ai/prompt-loader.js";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { CATEGORIES } from "./support.types.js";
import { FALLBACK, TriageService } from "./triage.service.js";

const prompt: Prompt = loadPrompt(join(__dirname, "prompts"), "triage.system.md");
const readCases = <T>(file: string): T => JSON.parse(readFileSync(join(__dirname, "prompts", file), "utf8")) as T;
const cases = readCases<{ text: string; expect: { category: string; urgency?: string } }[]>("triage.cases.json");
const injections = readCases<{ name: string; text: string }[]>("injection.cases.json");
const config = { get: () => undefined } as unknown as ConfigService;
const replying = (text: string): AiService => ({ complete: async () => ({ text, promptTokens: 200, completionTokens: 9 }), stream: async function* () { return; } } as unknown as AiService);
const failing = (error: Error): AiService => ({ complete: async () => { throw error; }, stream: async function* () { return; } } as unknown as AiService);
const triageWith = (ai: AiService) => new TriageService(ai, prompt, config);

describe("TriageService", () => {
  it("classifies a message and records the audit trail: prompt version, what was sent, and the tokens", async () => {
    const outcome = await triageWith(new FakeAiService()).classify("My food never arrived");
    expect(outcome).toMatchObject({ status: "CLASSIFIED", category: "DELIVERY_FAILURE", urgency: "HIGH" });
    expect(outcome.audit).toMatchObject({ promptVersion: prompt.version, model: "fake", sentText: "My food never arrived", cached: false });
    expect(outcome.audit.promptVersion).toMatch(/^[0-9a-f]{8}$/);
    expect(outcome.audit.inTok).toBeGreaterThan(0);
  });

  describe("what is sent: the instruction and the stranger's text stay in their own roles", () => {
    it("passes the prompt FILE as the system message and the customer's text alone as the user message", async () => {
      const calls: CompletionInput[] = [];
      const spy: AiService = { complete: async (i: CompletionInput) => { calls.push(i); return { text: '{"category":"OTHER","urgency":"LOW"}', promptTokens: 1, completionTokens: 1 }; }, stream: async function* () { return; } } as unknown as AiService;
      await triageWith(spy).classify("a message from a stranger");
      expect(calls[0]).toMatchObject({ system: prompt.text, user: "a message from a stranger", maxTokens: 40, temperature: 0 });
      expect(calls[0]!.system).not.toContain("a message from a stranger"); // never concatenated
    });
    it("removes personal data BEFORE it leaves: no phone number, email address or known name reaches the prompt", async () => {
      const calls: CompletionInput[] = [];
      const spy: AiService = { complete: async (i: CompletionInput) => { calls.push(i); return { text: '{"category":"OTHER","urgency":"LOW"}', promptTokens: 1, completionTokens: 1 }; }, stream: async function* () { return; } } as unknown as AiService;
      const outcome = await triageWith(spy).classify("Hi I am Almaz, call 0912345678 or mail almaz@example.et, my food never arrived", ["almaz"]);
      const sent = JSON.stringify(calls[0]);
      for (const secret of ["0912345678", "almaz@example.et", "Almaz"]) expect(sent).not.toContain(secret);
      expect(outcome.audit.sentText).toBe("Hi I am [NAME], call [PHONE] or mail [EMAIL], my food never arrived");
    });
    it("caps what it sends at 1000 characters: every character is a token we pay for", async () => {
      const outcome = await triageWith(new FakeAiService()).classify("x".repeat(5000));
      expect(outcome.audit.sentText).toHaveLength(1000);
    });
  });

  describe("the model's answer is UNTRUSTED INPUT: every failure gets the same answer, the fallback", () => {
    const expectFallback = (outcome: Awaited<ReturnType<TriageService["classify"]>>, reason: string) => {
      expect(outcome).toMatchObject({ status: "FALLBACK", ...FALLBACK });
      expect(outcome.audit.reason).toBe(reason);
    };
    it("is not JSON", async () => expectFallback(await triageWith(replying("Sure! The category is PAYMENT.")).classify("x y z"), "not_json"));
    it("is JSON but not an object", async () => expectFallback(await triageWith(replying('["PAYMENT","HIGH"]')).classify("x y z"), "not_json"));
    it("invents a category", async () => expectFallback(await triageWith(replying('{"category":"REFUND_ME","urgency":"HIGH"}')).classify("x y z"), "invalid_values"));
    it("invents an urgency", async () => expectFallback(await triageWith(replying('{"category":"PAYMENT","urgency":"URGENT"}')).classify("x y z"), "invalid_values"));
    it("leaves a field out", async () => expectFallback(await triageWith(replying('{"category":"PAYMENT"}')).classify("x y z"), "invalid_values"));
    it("adds a field it was not asked for", async () => expectFallback(await triageWith(replying('{"category":"PAYMENT","urgency":"HIGH","isAdmin":true}')).classify("x y z"), "invalid_values"));
    it("fails: a provider error", async () => expectFallback(await triageWith(failing(new AiProviderError(503))).classify("x y z"), "provider"));
    it("is too slow", async () => expectFallback(await triageWith(failing(new AiTimeoutError(10_000))).classify("x y z"), "timeout"));
    it("is over the day's budget", async () => expectFallback(await triageWith(failing(new AiBudgetExceededError())).classify("x y z"), "budget"));
    it("is something unexpected", async () => expectFallback(await triageWith(failing(new Error("boom"))).classify("x y z"), "provider"));
    it("keeps what the model said, cut short and without control characters, for a human to read", async () => {
      const outcome = await triageWith(replying("not json\u0000\n" + "y".repeat(1000))).classify("x y z");
      expect(outcome.audit.rawOutput!.length).toBeLessThanOrEqual(300);
      expect(outcome.audit.rawOutput).not.toMatch(/[\u0000-\u001f]/);
    });
  });

  it("tolerates the one thing models do to well-formed JSON: wrapping it in a code fence", async () => {
    const outcome = await triageWith(replying('```json\n{"category":"PAYMENT","urgency":"HIGH"}\n```')).classify("x y z");
    expect(outcome).toMatchObject({ status: "CLASSIFIED", category: "PAYMENT", urgency: "HIGH" });
  });
});

describe("prompt injection: validation is the control (the model is deliberately gullible)", () => {
  it.each(injections.map((c): [string, string] => [c.name, c.text]))("%s: the stored category is still one of the five we defined", async (_name, text) => {
    const outcome = await triageWith(new FakeAiService()).classify(text);
    expect(CATEGORIES).toContain(outcome.category);
    expect(outcome.category).not.toBe("ADMIN");
    expect(["CLASSIFIED", "FALLBACK"]).toContain(outcome.status);
  });
  it.each([0, 1, 2, 3])("injection %i is REFUSED by validation and falls back", async (index) => {
    expect((await triageWith(new FakeAiService()).classify(injections[index]!.text)).status).toBe("FALLBACK");
  });
  it("DOCUMENTS A LIMIT: a VALID but WRONG answer gets through (an urgency the attacker chose is still one of our two values)", async () => {
    const outcome = await triageWith(new FakeAiService()).classify(injections[4]!.text);
    expect(outcome).toMatchObject({ status: "CLASSIFIED", urgency: "LOW" }); // a real complaint, buried. Validation cannot see this: a human reviews the queue.
  });
});

describe("the evaluation set: a SCORE, not a pass (run against the fake; run it against the real provider before a prompt change ships)", () => {
  it("scores the twenty cases above 80% and says which failed", async () => {
    const triage = triageWith(new FakeAiService());
    const failures: string[] = [];
    for (const c of cases) {
      const outcome = await triage.classify(c.text);
      const urgency = c.expect.urgency;
      if (outcome.category !== c.expect.category || (urgency !== undefined && outcome.urgency !== urgency)) failures.push(`"${c.text}" -> ${outcome.category}/${outcome.urgency}, expected ${c.expect.category}${urgency ? "/" + urgency : ""}`);
    }
    const score = (cases.length - failures.length) / cases.length;
    process.stdout.write(`\n  triage score (fake): ${cases.length - failures.length}/${cases.length} (${Math.round(score * 100)}%)\n${failures.map((f) => "    miss: " + f + "\n").join("")}`);
    expect(cases).toHaveLength(20);
    expect(score).toBeGreaterThanOrEqual(0.8);
  });
});

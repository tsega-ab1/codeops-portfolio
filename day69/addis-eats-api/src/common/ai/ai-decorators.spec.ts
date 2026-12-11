import { Logger } from "@nestjs/common";
import { AiBudgetExceededError, AiProviderError, AiTimeoutError } from "./ai.service.js";
import type { AiService, CompletionInput, CompletionResult } from "./ai.service.js";
import { BudgetedAiService, UsageMeter } from "./decorators/budgeted-ai.service.js";
import { CachingAiService } from "./decorators/caching-ai.service.js";
import { MeteredAiService } from "./decorators/metered-ai.service.js";
import { TimeoutAiService } from "./decorators/timeout-ai.service.js";

const input = (user = "My food never arrived", over: Partial<CompletionInput> = {}): CompletionInput => ({ system: "S", user, maxTokens: 40, ...over });
const answer = (text = "ok", promptTokens = 100, completionTokens = 10): CompletionResult => ({ text, promptTokens, completionTokens });

function counting(result: CompletionResult | (() => Promise<CompletionResult>) = answer()) {
  const calls: CompletionInput[] = [];
  const service: AiService = {
    complete: async (i) => { calls.push(i); return typeof result === "function" ? result() : result; },
    // eslint-disable-next-line require-yield
    stream: async function* () { return; },
  };
  return { service, calls };
}

describe("TimeoutAiService (a provider that hangs must not hang us)", () => {
  it("answers normally when the provider is fast", async () => {
    expect((await new TimeoutAiService(counting().service, 200).complete(input())).text).toBe("ok");
  });
  it("rejects with AiTimeoutError when the provider takes too long", async () => {
    const hang = counting(() => new Promise<CompletionResult>(() => undefined));
    await expect(new TimeoutAiService(hang.service, 60).complete(input())).rejects.toBeInstanceOf(AiTimeoutError);
  });
});

describe("CachingAiService (the same input at temperature 0 should give the same answer)", () => {
  it("calls the provider once, and answers the repeat from the cache for free", async () => {
    const { service, calls } = counting();
    const cache = new CachingAiService(service, { maxEntries: 10, ttlMs: 60_000 });
    expect((await cache.complete(input())).cached).toBeUndefined();
    const again = await cache.complete(input());
    expect(calls).toHaveLength(1);
    expect(again).toMatchObject({ text: "ok", cached: true, promptTokens: 0, completionTokens: 0 }); // a hit costs nothing
  });
  it("does not share an answer between different inputs", async () => {
    const { service, calls } = counting();
    const cache = new CachingAiService(service, { maxEntries: 10, ttlMs: 60_000 });
    await cache.complete(input("one"));
    await cache.complete(input("two"));
    await cache.complete(input("one", { maxTokens: 99 })); // the limits are part of the key
    expect(calls).toHaveLength(3);
  });
  it("does not cache varied output (temperature above 0)", async () => {
    const { service, calls } = counting();
    const cache = new CachingAiService(service, { maxEntries: 10, ttlMs: 60_000 });
    await cache.complete(input("x", { temperature: 0.7 }));
    await cache.complete(input("x", { temperature: 0.7 }));
    expect(calls).toHaveLength(2);
  });
  it("makes ONE provider call for two identical calls at the same moment", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const { service, calls } = counting(async () => { await gate; return answer(); });
    const cache = new CachingAiService(service, { maxEntries: 10, ttlMs: 60_000 });
    const both = Promise.all([cache.complete(input()), cache.complete(input())]);
    release();
    await both;
    expect(calls).toHaveLength(1);
  });
  it("forgets an entry after its time to live, and the oldest entry when full", async () => {
    let now = 0;
    const { service, calls } = counting();
    const cache = new CachingAiService(service, { maxEntries: 2, ttlMs: 1000 }, () => now);
    await cache.complete(input("a"));
    now = 1500;
    await cache.complete(input("a")); // expired
    expect(calls).toHaveLength(2);
    await cache.complete(input("b"));
    await cache.complete(input("c")); // evicts the oldest (a)
    await cache.complete(input("a"));
    expect(calls).toHaveLength(5);
  });
  it("never caches a failure", async () => {
    let fail = true;
    const { service, calls } = counting(async () => { if (fail) throw new AiProviderError(503); return answer(); });
    const cache = new CachingAiService(service, { maxEntries: 10, ttlMs: 60_000 });
    await expect(cache.complete(input())).rejects.toBeInstanceOf(AiProviderError);
    fail = false;
    expect((await cache.complete(input())).text).toBe("ok");
    expect(calls).toHaveLength(2);
  });
});

describe("BudgetedAiService (fail CLOSED when the day's tokens are spent)", () => {
  it("counts the tokens of every call, and refuses once the budget is used", async () => {
    const meter = new UsageMeter();
    const budget = new BudgetedAiService(counting(answer("ok", 100, 10)).service, meter, 250);
    await budget.complete(input()); // 110
    await budget.complete(input()); // 220
    await budget.complete(input()); // 330: allowed, it started under the limit
    expect(meter.used()).toBe(330);
    await expect(budget.complete(input())).rejects.toBeInstanceOf(AiBudgetExceededError);
  });
  it("does not call the provider at all once the budget is spent", async () => {
    const { service, calls } = counting();
    const meter = new UsageMeter();
    meter.add(1000);
    await expect(new BudgetedAiService(service, meter, 1000).complete(input())).rejects.toBeInstanceOf(AiBudgetExceededError);
    expect(calls).toHaveLength(0);
  });
  it("starts a new budget each UTC day", () => {
    let now = new Date("2026-12-05T23:59:00Z");
    const meter = new UsageMeter(() => now);
    meter.add(500);
    expect(meter.used()).toBe(500);
    now = new Date("2026-12-06T00:01:00Z");
    expect(meter.used()).toBe(0);
  });
  it("refuses a stream too, and counts what it streams", async () => {
    const meter = new UsageMeter();
    const streaming: AiService = { complete: async () => answer(), stream: async function* () { yield "hello "; yield "world"; } };
    const budget = new BudgetedAiService(streaming, meter, 1_000_000);
    for await (const _ of budget.stream(input())) { /* drain */ }
    expect(meter.used()).toBeGreaterThan(0);
    meter.add(10_000_000);
    await expect(async () => { for await (const _ of budget.stream(input())) { /* never */ } }).rejects.toBeInstanceOf(AiBudgetExceededError);
  });
});

describe("MeteredAiService (cost you can READ: latency and both token counts, never the words)", () => {
  let log: jest.SpyInstance;
  let warn: jest.SpyInstance;
  beforeEach(() => {
    log = jest.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
    warn = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => { log.mockRestore(); warn.mockRestore(); });

  it("logs ms, inTok, outTok and cached", async () => {
    await new MeteredAiService(counting(answer("the completion", 160, 18)).service).complete(input("a customer's private message"));
    expect(String(log.mock.calls[0]?.[0])).toMatch(/^complete ms=\d+ inTok=160 outTok=18 cached=false$/);
  });
  it("NEVER logs the customer's message or the completion", async () => {
    await new MeteredAiService(counting(answer("the completion text", 1, 1)).service).complete(input("a customer's private message 0912345678"));
    const everything = JSON.stringify([log.mock.calls, warn.mock.calls]);
    expect(everything).not.toContain("private message");
    expect(everything).not.toContain("0912345678");
    expect(everything).not.toContain("the completion text");
  });
  it("logs the REASON for a failure and nothing else about it", async () => {
    const failing = counting(async () => { throw new AiTimeoutError(10_000); });
    await expect(new MeteredAiService(failing.service).complete(input("secret words"))).rejects.toBeInstanceOf(AiTimeoutError);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/^complete failed ms=\d+ reason=timeout$/);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret words");
  });
  it("logs a stream's latency and an estimate of its tokens, and says whether it was cancelled", async () => {
    const controller = new AbortController();
    const streaming: AiService = { complete: async () => answer(), stream: async function* () { yield "hello "; controller.abort(); yield "world"; } };
    for await (const _ of new MeteredAiService(streaming).stream(input(), controller.signal)) { /* drain */ }
    expect(String(log.mock.calls[0]?.[0])).toMatch(/^stream ms=\d+ inTok~\d+ outTok~\d+ outcome=cancelled$/);
  });
});

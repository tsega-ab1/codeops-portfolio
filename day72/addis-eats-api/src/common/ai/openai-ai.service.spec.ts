import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { AiProviderError, AiTimeoutError } from "./ai.service.js";
import { OpenAiService } from "./openai-ai.service.js";

// A real OpenAI client talking to a local imitation of the provider: so we can SEE what goes over the wire, and break it on purpose
type Seen = { path: string; authorization: string | undefined; body: Record<string, unknown> };
let server: Server;
let baseUrl: string;
let seen: Seen[];
let script: ((req: IncomingMessage, res: ServerResponse, n: number) => void)[];

const json = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
const completion = (text: string) => ({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 150, completion_tokens: 9 } });

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      seen.push({ path: req.url ?? "", authorization: req.headers.authorization, body: raw ? JSON.parse(raw) : {} });
      (script[Math.min(seen.length - 1, script.length - 1)] ?? ((_, r) => json(r, 200, completion("")))) (req, res, seen.length);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
afterAll(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
beforeEach(() => { seen = []; script = []; });

const service = (over: { timeoutMs?: number; maxRetries?: number } = {}) => new OpenAiService({ apiKey: "test-key", model: "test-model", baseUrl, timeoutMs: 2000, maxRetries: 2, ...over });
const request = { system: "You classify messages.", user: "My food never arrived", maxTokens: 40 };

describe("OpenAiService, against a local imitation of the provider", () => {
  it("sends the instruction and the customer's text in SEPARATE roles, with the key, the model and the limits", async () => {
    script = [(_, res) => json(res, 200, completion('{"category":"PAYMENT","urgency":"HIGH"}'))];
    const result = await service().complete(request);
    expect(result).toEqual({ text: '{"category":"PAYMENT","urgency":"HIGH"}', promptTokens: 150, completionTokens: 9 });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.path).toBe("/v1/chat/completions");
    expect(seen[0]!.authorization).toBe("Bearer test-key");
    expect(seen[0]!.body).toMatchObject({
      model: "test-model", temperature: 0, max_tokens: 40,
      messages: [{ role: "system", content: "You classify messages." }, { role: "user", content: "My food never arrived" }],
    });
  });

  it("retries a 429 (and pays only for the answer that works)", async () => {
    script = [(_, res) => json(res, 429, { error: { message: "slow down" } }), (_, res) => json(res, 200, completion("ok"))];
    expect((await service().complete(request)).text).toBe("ok");
    expect(seen).toHaveLength(2);
  }, 10_000);

  it("gives up on a failing provider after the retries (1 call and 2 retries), with an error that carries nothing but the status", async () => {
    script = [(_, res) => json(res, 500, { error: { message: "internal: key sk-test-key leaked here" } })];
    const error = await service().complete(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiProviderError);
    expect((error as Error).message).toBe("The AI provider failed (HTTP 500)");
    expect(seen).toHaveLength(3);
  }, 15_000);

  it("NEVER retries a 400: the request was wrong and will be wrong again (every attempt is a charge)", async () => {
    script = [(_, res) => json(res, 400, { error: { message: "bad request" } })];
    await expect(service().complete(request)).rejects.toBeInstanceOf(AiProviderError);
    expect(seen).toHaveLength(1);
  });

  it("times out instead of waiting forever", async () => {
    script = [() => undefined]; // never answers
    const started = Date.now();
    await expect(service({ timeoutMs: 250, maxRetries: 0 }).complete(request)).rejects.toBeInstanceOf(AiTimeoutError);
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it("streams a completion piece by piece", async () => {
    script = [(_, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const piece of ["Doro ", "Wat ", "is ready"]) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
    }];
    const pieces: string[] = [];
    for await (const piece of service().stream(request)) pieces.push(piece);
    expect(pieces).toEqual(["Doro ", "Wat ", "is ready"]);
    expect(seen[0]!.body).toMatchObject({ stream: true });
  });
});

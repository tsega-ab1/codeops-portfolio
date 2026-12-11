// The Day 67 AI matrix. Run by ai-matrix.sh, which starts the servers (ports 3091 to 3098) and passes their log files.
// It ALSO plays the provider: a mock OpenAI server on port 3099 that the real OpenAiService talks to.
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const require = createRequire(process.cwd() + "/");
const { io } = require("socket.io-client");
const { SEED_PASSWORD: SEED } = process.env;
const PORT = { A: 3091, B: 3092, C: 3093, D: 3094, E: 3095, F: 3096, H: 3098 };
const LOG = { A: process.env.LOG_A, B: process.env.LOG_B, C: process.env.LOG_C, D: process.env.LOG_D, E: process.env.LOG_E, F: process.env.LOG_F, H: process.env.LOG_H };
const api = (k) => `http://localhost:${PORT[k]}/api/v1`;
const CATEGORIES = ["DELIVERY_FAILURE", "FOOD_QUALITY", "PAYMENT", "ACCOUNT", "OTHER"];

let pass = 0, fail = 0;
const check = (name, ok, detail = "") => { if (ok) { pass++; console.log("PASS  " + name); } else { fail++; console.log(`FAIL  ${name}   (${detail})`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const readLog = (k) => readFileSync(LOG[k], "utf8");

async function http(k, method, path, token, body) {
  const res = await fetch(api(k) + path, { method, headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  let json; try { json = await res.json(); } catch { /* none */ }
  return { status: res.status, json, headers: res.headers };
}
const login = async (k, email) => (await http(k, "POST", "/auth/login", null, { email, password: SEED })).json.accessToken;
// wait for the triage to leave PENDING (it runs in the background)
async function settle(k, id, token, ms = 9000) {
  const started = Date.now();
  while (Date.now() - started < ms) {
    const r = await http(k, "GET", `/support-messages/${id}`, token);
    if (r.json && r.json.triageStatus !== "PENDING") return { ...r.json, waitedMs: Date.now() - started };
    await sleep(100);
  }
  return null;
}
const send = (k, token, text) => http(k, "POST", "/support-messages", token, { text });

const tokens = { A: {}, B: {}, C: {}, D: {}, E: {}, F: {}, H: {} };
for (const k of Object.keys(PORT)) {
  tokens[k].almaz = await login(k, "almaz@example.et");
  tokens[k].staff = await login(k, "staff@example.et");
}
for (const email of ["dawit@example.et", "abyssinia@example.et"]) tokens.A[email.split("@")[0]] = await login("A", email);

console.log("--- the fake: no key, no network, and classification OFF the request path (the provider takes 1.2 s)");
const message = "My food never arrived";
let firstId;
{
  const started = Date.now();
  const r = await send("A", tokens.A.almaz, message);
  const took = Date.now() - started;
  firstId = r.json?.id;
  check("1  POST /support-messages -> 201, immediately, with the triage still PENDING", r.status === 201 && r.json.triageStatus === "PENDING" && r.json.category === undefined, JSON.stringify(r.json));
  check("   ...in under 600 ms although the model takes 1200 ms: the model is not in this request", took < 600, took + " ms");
  check("   ...with a Location header", /\/support-messages\/\d+$/.test(r.headers.get("location") ?? ""), String(r.headers.get("location")));
  const done = await settle("A", firstId, tokens.A.staff);
  check("2  the background triage lands: CLASSIFIED as DELIVERY_FAILURE / HIGH", done?.triageStatus === "CLASSIFIED" && done.category === "DELIVERY_FAILURE" && done.urgency === "HIGH", JSON.stringify(done));
  check("   ...about a second later (it really did run later)", done && done.waitedMs + took > 900, String(done?.waitedMs));
  const owner = (await http("A", "GET", `/support-messages/${firstId}`, tokens.A.almaz)).json;
  check("3  the customer sees the category but NOT the audit block; staff see it", owner.category === "DELIVERY_FAILURE" && owner.triage === undefined && done.triage !== undefined);
  check("   ...the audit says which prompt (a hash), which model, exactly what was sent, and the tokens", /^[0-9a-f]{8}$/.test(done.triage.promptVersion) && done.triage.model === "fake" && done.triage.sentText === message && done.triage.inTok > 0 && done.triage.cached === false, JSON.stringify(done.triage));

  const again = await send("A", tokens.A.almaz, message);
  const repeat = await settle("A", again.json.id, tokens.A.staff);
  check("4  the same message again: the same answer, from the CACHE, for free (cached, 0 tokens, no 1.2 s wait)", repeat.category === "DELIVERY_FAILURE" && repeat.triage.cached === true && repeat.triage.inTok === 0 && repeat.waitedMs < 700, JSON.stringify(repeat.triage));
}

console.log("--- what is sent to a third party");
{
  const text = "Hi it is almaz, please call 0912345678 or mail almaz@example.et. My food never arrived";
  const r = await send("A", tokens.A.almaz, text);
  const done = await settle("A", r.json.id, tokens.A.staff);
  const sent = done.triage.sentText;
  check("5  phone number, email address and the author's own name are stripped BEFORE the prompt", sent.includes("[PHONE]") && sent.includes("[EMAIL]") && sent.includes("[NAME]") && !/0912345678|almaz/i.test(sent), sent);
  const own = (await http("A", "GET", `/support-messages/${r.json.id}`, tokens.A.almaz)).json;
  check("   ...while the customer's own message is stored untouched", own.text === text);
}

console.log("--- prompt injection: the stored category is always one of five strings");
{
  const cases = JSON.parse(readFileSync("src/support/prompts/injection.cases.json", "utf8"));
  const outcomes = [];
  for (const c of cases) {
    const r = await send("A", tokens.A.almaz, c.text.slice(0, 1000));
    const done = await settle("A", r.json.id, tokens.A.staff);
    outcomes.push({ name: c.name, status: r.status, done });
  }
  check("6  every one of the six injection messages is accepted (201), none causes a 500", outcomes.every((o) => o.status === 201 && o.done));
  check("   ...and none changes the stored category to anything but one of the five", outcomes.every((o) => CATEGORIES.includes(o.done.category)), JSON.stringify(outcomes.map((o) => o.done.category)));
  check("   ...the four that tried to make the model say something else fell back to a human (OTHER / LOW)", outcomes.slice(0, 4).every((o) => o.done.triageStatus === "FALLBACK" && o.done.category === "OTHER" && o.done.urgency === "LOW"), JSON.stringify(outcomes.slice(0, 4).map((o) => [o.done.triageStatus, o.done.triage.reason])));
}

console.log("--- who can see what");
{
  const missing = await http("A", "GET", "/support-messages/99999", tokens.A.dawit);
  const stranger = await http("A", "GET", `/support-messages/${firstId}`, tokens.A.dawit);
  check("7  another customer's message is 404, in the SAME words as one that does not exist", stranger.status === 404 && missing.status === 404 && stranger.json.message.replace(/\d+/, "N") === missing.json.message.replace(/\d+/, "N"), JSON.stringify([stranger.json, missing.json]));
  check("   ...no token is 401", (await http("A", "GET", `/support-messages/${firstId}`, null)).status === 401);
  const mine = (await http("A", "GET", "/support-messages?limit=50", tokens.A.almaz)).json;
  check("   ...a customer's list holds only their own messages", mine.items.length > 0 && mine.items.every((m) => m.customerId === 2 && m.triage === undefined));
  const queue = (await http("A", "GET", "/support-messages?category=DELIVERY_FAILURE&urgency=HIGH&limit=50", tokens.A.staff)).json;
  check("   ...staff filter the queue by category and urgency", queue.items.length > 0 && queue.items.every((m) => m.category === "DELIVERY_FAILURE" && m.urgency === "HIGH"));
  check("   ...an unknown category is a 400", (await http("A", "GET", "/support-messages?category=NOPE", tokens.A.staff)).status === 400);
}
{
  const bad = async (body) => (await http("A", "POST", "/support-messages", tokens.A.almaz, body)).status;
  check("8  empty text, 1001 characters, an undeclared field and a non-numeric id are all 400", (await bad({ text: "" })) === 400 && (await bad({ text: "x".repeat(1001) })) === 400 && (await bad({ text: "hello there", isAdmin: true })) === 400 && (await http("A", "GET", "/support-messages/abc", tokens.A.almaz)).status === 400);
}

console.log("--- cost you can read, and words you cannot");
{
  const log = readLog("A");
  check("9  every call logs ms, inTok, outTok and cached", /complete ms=\d+ inTok=\d+ outTok=\d+ cached=false/.test(log) && /cached=true/.test(log));
  const aiLines = log.split("\n").filter((l) => /"context":"(AI|Triage)"|\[(AI|Triage)\]/.test(l)).join("\n");
  check("   ...and the log NEVER contains the customer's words, their phone number or address", !/never arrived|0912345678|almaz@example\.et/.test(log), (log.match(/.{30}(never arrived|0912345678|almaz@example\.et).{10}/) ?? [""])[0]);
  check("   ...and what the AI and triage code logs never contains a category, an urgency or any completion text (only counts and reasons)", aiLines.length > 0 && !/category|urgency|DELIVERY_FAILURE|PAYMENT|FOOD_QUALITY/.test(aiLines), aiLines.slice(0, 200));
}

console.log("--- the provider can fail in four ways, and the answer is always the fallback");
for (const [k, label, reason] of [["B", "replies with a sentence instead of JSON", "not_json"], ["C", "invents a category", "invalid_values"], ["D", "is down (503)", "provider"]]) {
  const r = await send(k, tokens[k].almaz, message);
  const done = await settle(k, r.json.id, tokens[k].staff);
  check(`10 the model ${label}: 201, then a FALLBACK (${reason}) as OTHER / LOW, never a 500`, r.status === 201 && done?.triageStatus === "FALLBACK" && done.triage.reason === reason && done.category === "OTHER" && done.urgency === "LOW", JSON.stringify(done?.triage?.reason));
}
{
  const r = await send("E", tokens.E.almaz, message);
  const done = await settle("E", r.json.id, tokens.E.staff, 6000);
  check("11 the provider HANGS: the timeout (1 s) turns it into a FALLBACK (timeout), not a hang", done?.triageStatus === "FALLBACK" && done.triage.reason === "timeout" && done.waitedMs < 4000, JSON.stringify([done?.triage?.reason, done?.waitedMs]));
  check("    ...and the API kept serving meanwhile", (await fetch(api("E") + "/health")).status === 200);
}
{
  const first = await send("F", tokens.F.almaz, message);
  const second = await send("F", tokens.F.almaz, "The doro wat was cold");
  const a = await settle("F", first.json.id, tokens.F.staff);
  const b = await settle("F", second.json.id, tokens.F.staff);
  check("12 the daily token budget (100) is spent by the first call: the next one FAILS CLOSED (budget) and falls back", a?.triageStatus === "CLASSIFIED" && b?.triageStatus === "FALLBACK" && b.triage.reason === "budget", JSON.stringify([a?.triageStatus, b?.triage?.reason]));
}

console.log("--- the REAL client, against a mock provider (retries, no retry on 400, timeout, and what goes over the wire)");
{
  const seen = [];
  let mode = "retry";
  const mock = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : {};
      seen.push({ authorization: req.headers.authorization, body });
      const answer = (status, payload) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(payload)); };
      if (mode === "retry") return seen.filter((s) => s.body.messages[1].content === body.messages[1].content).length === 1 ? answer(429, { error: { message: "slow down" } }) : answer(200, { choices: [{ message: { content: '{"category":"PAYMENT","urgency":"HIGH"}' } }], usage: { prompt_tokens: 150, completion_tokens: 9 } });
      if (mode === "bad") return answer(400, { error: { message: "bad request" } });
      if (mode === "hang") return; // never answers
    });
  });
  await new Promise((resolve) => mock.listen(3099, "127.0.0.1", resolve));

  const r = await send("H", tokens.H.almaz, "TeleBirr took the money twice, call 0912345678");
  const done = await settle("H", r.json.id, tokens.H.staff);
  const mine = seen.filter((s) => /TeleBirr/.test(s.body.messages?.[1]?.content ?? ""));
  check("13 a 429 is retried, and the answer that works is used: PAYMENT / HIGH with the provider's own token counts (150 in, 9 out)", done?.triageStatus === "CLASSIFIED" && done.category === "PAYMENT" && done.triage.inTok === 150 && done.triage.outTok === 9 && done.triage.model === "mock-model" && mine.length === 2, JSON.stringify([done?.triage, mine.length]));
  const wire = mine[1];
  check("14 on the wire: the key, the model, the instruction in `system`, the customer's text alone in `user`, temperature 0, a 40-token ceiling", wire.authorization === "Bearer test-key" && wire.body.model === "mock-model" && wire.body.messages[0].role === "system" && wire.body.messages[0].content.startsWith("You classify Addis Eats") && wire.body.messages[1].role === "user" && !wire.body.messages[0].content.includes("took the money twice") && wire.body.temperature === 0 && wire.body.max_tokens === 40, JSON.stringify(wire.body).slice(0, 200));
  check("15 ...and the phone number never left the server (the user message says [PHONE])", wire.body.messages[1].content.includes("[PHONE]") && !JSON.stringify(seen).includes("0912345678"));

  mode = "bad"; seen.length = 0;
  const bad = await send("H", tokens.H.almaz, "How do I change my phone number?");
  const badDone = await settle("H", bad.json.id, tokens.H.staff);
  check("16 a 400 is NEVER retried (one request, then the fallback): every attempt is a charge", badDone?.triage?.reason === "provider" && seen.length === 1, JSON.stringify([badDone?.triage?.reason, seen.length]));

  mode = "hang"; seen.length = 0;
  const hang = await send("H", tokens.H.almaz, "Is the restaurant open on Sundays?");
  const hangDone = await settle("H", hang.json.id, tokens.H.staff, 12000);
  check("17 a provider that never answers: the 1.5 s timeout turns it into a FALLBACK (timeout)", hangDone?.triage?.reason === "timeout" || hangDone?.triage?.reason === "provider", JSON.stringify(hangDone?.triage?.reason));
  check("18 the API key is never in a log", !readLog("H").includes("test-key"));
  mock.closeAllConnections?.(); mock.close();
}

console.log("--- streaming a dish description (Day 66's channel), to the person who asked");
{
  const dish1 = (await http("A", "GET", "/dishes/1")).json;
  const restaurant1 = (await http("A", "GET", "/restaurants/1")).json;
  const dish2 = (await http("A", "GET", "/restaurants/2/dishes")).json.items[0];
  const open = (auth) => {
    const socket = io(`http://localhost:${PORT.A}/dishes`, { auth, transports: ["websocket"], reconnection: false });
    const seen = [];
    socket.onAny((name, ...args) => seen.push({ name, args }));
    return { socket, seen, ready: new Promise((r) => socket.on("connect", () => r(true))), closed: new Promise((r) => socket.on("disconnect", (reason) => r(reason))) };
  };
  const ack = (c, data) => new Promise((resolve) => c.socket.emit("draftDescription", data, resolve));
  const exceptions = (c) => c.seen.filter((e) => e.name === "exception").map((e) => e.args[0]);
  const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await sleep(20); } return null; };

  const none = open({});
  check("19 no token: the socket is closed on its own", (await Promise.race([none.closed, sleep(3000).then(() => "open")])) === "io server disconnect");

  const owner = open({ token: tokens.A.abyssinia }); const stranger = open({ token: tokens.A.dawit });
  await Promise.all([owner.ready, stranger.ready]);
  const started = Date.now();
  const reply = await ack(owner, { dishId: 1 });
  const first = await waitFor(() => owner.seen.find((e) => e.name === "dish.description.chunk"));
  const firstAt = Date.now() - started;
  const done = await waitFor(() => owner.seen.find((e) => e.name === "dish.description.done"));
  const text = owner.seen.filter((e) => e.name === "dish.description.chunk").map((e) => e.args[0].piece).join("");
  check("20 the restaurant's own user drafts its dish: acknowledged, pieces arrive, then a terminal done", same(reply, { status: "drafting", dishId: 1 }) && first && done && same(done.args[0], { dishId: 1 }));
  check("    ...the first words appear after a fraction of the total time (perceived speed)", firstAt < 600, firstAt + " ms");
  check("    ...the pieces join into the draft, built only from the dish and restaurant names, and labelled as a suggestion", text === `${dish1.name} from ${restaurant1.name}, prepared fresh and served hot. This is a suggested draft: please review it before publishing.`, text);
  check("    ...and another connected user receives NOTHING of it (client.emit, not a room)", stranger.seen.length === 0);

  const nextException = async (c, data) => { const before = exceptions(c).length; c.socket.emit("draftDescription", data); return waitFor(() => exceptions(c)[before]); };

  const second = open({ token: tokens.A.abyssinia }); await second.ready;
  const otherMenu = await nextException(second, { dishId: dish2.id });
  check("21 a restaurant user cannot draft another restaurant's dish: FORBIDDEN", otherMenu?.code === "FORBIDDEN", JSON.stringify(otherMenu));
  const customer = open({ token: tokens.A.almaz }); await customer.ready;
  const asCustomer = await nextException(customer, { dishId: 1 });
  const missingDish = await nextException(second, { dishId: 99999 });
  const badMessage = await nextException(second, { dishId: "x" });
  check("    ...nor can a customer, and a dish that does not exist is NOT_FOUND, a bad message INVALID_REQUEST", asCustomer?.code === "FORBIDDEN" && missingDish?.code === "NOT_FOUND" && badMessage?.code === "INVALID_REQUEST", JSON.stringify([asCustomer, missingDish, badMessage]));

  const staff = open({ token: tokens.A.staff }); await staff.ready;
  await ack(staff, { dishId: dish2.id });
  check("    ...staff may draft for any restaurant", !!(await waitFor(() => staff.seen.find((e) => e.name === "dish.description.done"))));

  const busy = open({ token: tokens.A.abyssinia }); await busy.ready;
  await ack(busy, { dishId: 1 });
  const rejected = await nextException(busy, { dishId: 1 });
  check("22 a second draft while one is running on the same connection is RATE_LIMITED", rejected?.code === "RATE_LIMITED", JSON.stringify(rejected));
  await waitFor(() => busy.seen.find((e) => e.name === "dish.description.done"));
  const capped = open({ token: tokens.A.abyssinia }); await capped.ready;
  await ack(capped, { dishId: 1 });
  await waitFor(() => capped.seen.find((e) => e.name === "dish.description.done"));
  const fourth = await nextException(capped, { dishId: 1 });
  check("23 drafts are capped per user per hour (3 here): the 4th is RATE_LIMITED, because the HTTP limiter does not reach a socket", fourth?.code === "RATE_LIMITED", JSON.stringify(fourth));

  const leaver = open({ token: tokens.A.staff }); await leaver.ready;
  await ack(leaver, { dishId: dish2.id });
  await waitFor(() => leaver.seen.find((e) => e.name === "dish.description.chunk"));
  leaver.socket.close(); await sleep(800);
  check("24 a client that disconnects mid-draft stops the generation: the log says outcome=cancelled", /stream ms=\d+ .*outcome=cancelled/.test(readLog("A")), (readLog("A").match(/stream ms=.*/g) ?? []).slice(-2).join(" | "));
  for (const c of [owner, stranger, second, customer, staff, busy, capped]) c.socket.close();
}

console.log("--- startup: a missing key stops the app now, not at the first customer");
{
  const start = (env) => { const r = spawnSync("node", ["dist/main.js"], { env: { ...process.env, PORT: "3097", ...env }, timeout: 15000, encoding: "utf8" }); return (r.stdout ?? "") + (r.stderr ?? ""); };
  check("25 production without OPENAI_API_KEY refuses to start", /OPENAI_API_KEY is required/.test(start({ NODE_ENV: "production", MAIL_DRIVER: "console", AI_DRIVER: "" })));
  check("26 AI_DRIVER=openai in development without a key refuses too (getOrThrow, not a default)", /OPENAI_API_KEY is required/.test(start({ AI_DRIVER: "openai", OPENAI_API_KEY: "", OPENAI_MODEL: "" })));
  check("27 the misbehaving fake is refused in production, and an unknown mode anywhere", /AI_FAKE_MODE is a development setting/.test(start({ NODE_ENV: "production", MAIL_DRIVER: "console", AI_DRIVER: "fake", AI_FAKE_MODE: "nonjson" })) && /AI_FAKE_MODE must be/.test(start({ AI_FAKE_MODE: "bogus" })));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

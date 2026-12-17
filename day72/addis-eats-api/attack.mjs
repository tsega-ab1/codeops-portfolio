// The Day 63 attack list, run against YOUR OWN API on YOUR OWN machine (see attack.sh).
// Prints what each attack ACTUALLY did. With --write it appends a dated result table to SECURITY.md without replacing Day 63.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";

const require = createRequire(process.cwd() + "/");
const jwt = require("jsonwebtoken");
const { A, B, C } = process.env; // A: real limits, B: relaxed login limits, C: production mode
const WRITE = process.argv.includes("--write");
const SEED = process.env.SEED_PASSWORD;
const rows = [];

const call = async (base, method, path, { token, body, headers = {}, raw } = {}) => {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined && !raw) h["Content-Type"] = "application/json";
  const res = await fetch(base + "/api/v1" + path, { method, headers: h, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, headers: res.headers, text, json };
};
const login = async (base, email) => (await call(base, "POST", "/auth/login", { body: { email, password: SEED } })).json?.accessToken;
const FIVE = ["statusCode", "message", "path", "timestamp", "requestId"];
const fiveFields = (j) => j && FIVE.every((k) => k in j);
const leaksStack = (text) => /\bat [\w$.<>]+ \(|node_modules|\.ts:\d+|stack/i.test(text);
const add = (n, item, attack, expected, pass, actual, before, changed) => rows.push({ n, item, attack, expected, pass, actual, before, changed });
const pool = async (items, size, fn) => { const out = []; let i = 0; await Promise.all(Array.from({ length: size }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; };

const almaz = await login(B, "almaz@example.et");
const staff = await login(B, "staff@example.et");
const yod = await login(B, "abyssinia@example.et");
if (!almaz || !staff || !yod) { console.error("Could not log in on the relaxed server: is SEED_PASSWORD set in .env?"); process.exit(2); }

// 1  API1: walk the order ids with your own token
{
  const own = (await call(B, "GET", "/orders?limit=50", { token: almaz })).json.items.map((o) => o.id);
  const ids = Array.from({ length: 500 }, (_, i) => i + 1);
  const results = await pool(ids, 20, async (id) => ({ id, status: (await call(B, "GET", `/orders/${id}`, { token: almaz })).status }));
  const ok200 = results.filter((r) => r.status === 200).map((r) => r.id);
  const n404 = results.filter((r) => r.status === 404).length;
  const other = results.filter((r) => r.status !== 200 && r.status !== 404).length;
  const pass = ok200.every((id) => own.includes(id)) && ok200.length === own.filter((id) => id <= 500).length && other === 0;
  add(1, "API1", "GET /orders/1..500 with a customer's own token", "404 for every stranger's order",
    pass, `${ok200.length} x 200 (ids ${ok200.sort((a, b) => a - b).join(",")}: all her own), ${n404} x 404, ${other} other`,
    "Closed on Day 62 (policy); the 404 body is identical to a missing order's", "Nothing today. Day 62's OrderPolicyGuard answers 404.");
}

// 2  API3: mass assignment
{
  const r = await call(B, "POST", "/auth/register", { body: { email: `mass${Date.now()}@example.et`, password: "a-long-passphrase-123", roles: ["staff"] } });
  const names = JSON.stringify(r.json?.message ?? "");
  add(2, "API3", 'Register with "roles": ["staff"] in the body', "400, naming roles",
    r.status === 400 && /roles/.test(names), `${r.status}: ${names}`,
    "400 (forbidNonWhitelisted, Day 58)", "Kept. AuthService also sets roles itself; the body is never spread into a user.");
}

// 3  API6: brute force on login (server A has the real limits)
{
  const statuses = []; let last;
  for (let i = 0; i < 6; i++) {
    last = await call(A, "POST", "/auth/login", { body: { email: "almaz@example.et", password: "definitely-wrong-1" } });
    statuses.push(last.status);
  }
  const retry = Number(last.headers.get("retry-after"));
  const pass = statuses.slice(0, 5).every((s) => s === 401) && statuses[5] === 429 && retry > 0 && fiveFields(last.json) && last.json.requestId && last.json.message === "Too many requests";
  add(3, "API6", "Six wrong logins in a row", "429 with Retry-After",
    pass, `${statuses.join(" ")}, Retry-After: ${last.headers.get("retry-after")}s, five-field body with requestId`,
    "401 x 6: nothing ever limited it", "@nestjs/throttler: 5 login attempts per 15 minutes per address, Retry-After on the 429.");
}

// 4  API4: oversized body
{
  const big = JSON.stringify({ x: "a".repeat(5 * 1024 * 1024) });
  const r = await call(B, "POST", "/orders", { token: almaz, raw: big, headers: { "Content-Type": "application/json" } });
  add(4, "API4", "POST a 5 MB JSON body", "413, refused",
    r.status === 413 && fiveFields(r.json) && !leaksStack(r.text), `${r.status}: ${JSON.stringify(r.json?.message)}, no stack trace`,
    "500 Internal server error: the body parser's error was not mapped, so a client mistake looked like our bug",
    "100 kb body limit, and the error filter maps body-parser errors (413, malformed JSON 400) to their real status.");
}

// 5  API5: function-level
{
  const r = await call(B, "DELETE", "/orders/1", { token: almaz });
  add(5, "API5", "DELETE /orders/1 as a customer", "403", r.status === 403, `${r.status}: ${JSON.stringify(r.json?.message)}`,
    "403 (policy, Day 62)", "Nothing today.");
}

// 6  API2: no credentials
{
  const r = await call(B, "GET", "/orders");
  add(6, "API2", "A request with no Authorization header", "401", r.status === 401, `${r.status}: ${JSON.stringify(r.json?.message)}`,
    "401 (global JwtAuthGuard, Day 61)", "Nothing today.");
}

// 7  API2: expired token, signed with the real secret
{
  const expired = jwt.sign({ sub: 2, email: "almaz@example.et", roles: ["customer"] }, process.env.JWT_ACCESS_SECRET, { expiresIn: -60 });
  const r = await call(B, "GET", "/auth/me", { token: expired });
  add(7, "API2", "A correctly signed token that expired a minute ago", "401", r.status === 401, `${r.status}: ${JSON.stringify(r.json?.message)}`,
    "401 expected (Day 61); not measured before today", "Nothing today.");
}

// 8  API8/9: docs in production
{
  const prod = await call(C, "GET", "/docs").catch(() => ({ status: "no answer" }));
  const dev = await fetch(B + "/docs").then((r) => r.status);
  add(8, "API8, API9", "GET /docs with NODE_ENV=production", "404", prod.status === 404, `production: ${prod.status} (development: ${dev})`,
    "404 in production (Day 60)", "Nothing today. Swagger stays off in production.");
}

// 9  API8: preflight from a stranger's origin, and from the real one
{
  const pf = (origin) => fetch(B + "/api/v1/orders", { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type" } });
  const evil = await pf("https://evil.example");
  const good = await pf("http://localhost:5173");
  const evilAllowed = evil.headers.get("access-control-allow-origin");
  const goodAllowed = good.headers.get("access-control-allow-origin");
  add(9, "API8", "An OPTIONS preflight from https://evil.example", "Not allowed (and the listed origin is)",
    !evilAllowed && goodAllowed === "http://localhost:5173",
    `evil.example: ${evil.status}, Access-Control-Allow-Origin ${evilAllowed ?? "absent"}; localhost:5173: ${good.status}, allow-origin ${goodAllowed ?? "absent"}`,
    "404 and no CORS headers at all: refused by accident, and the real frontend could not call the API either",
    "enableCors with an explicit list from CORS_ORIGINS; credentials false (we use a Bearer header, not cookies).");
}

// 10  API8: force a 500 and read the body
{
  const dev = await call(B, "GET", "/debug/boom", { token: staff });
  const prod = await call(C, "GET", "/debug/boom").catch(() => ({ status: "no answer" }));
  add(10, "API8", "Force a 500 and read the body", "No stack trace",
    dev.status === 500 && fiveFields(dev.json) && dev.json.message === "Internal server error" && !leaksStack(dev.text) && prod.status === 404,
    `${dev.status}: ${JSON.stringify(dev.json?.message)}, five fields, no stack; in production the debug route does not exist (${prod.status})`,
    "Nothing could trigger one safely, so it had never been checked", "Added a staff-only /debug/boom (never mounted in production) to prove the filter hides the detail.");
}

// Extras beyond the ten
{
  const r = await call(B, "GET", "/restaurants");
  const h = (k) => r.headers.get(k);
  const pass = !h("x-powered-by") && !!h("strict-transport-security") && h("x-content-type-options") === "nosniff" && !!h("content-security-policy") && !!h("x-frame-options");
  add("x1", "API8", "Read the security headers on any response", "helmet's set, X-Powered-By gone", pass,
    `X-Powered-By ${h("x-powered-by") ?? "absent"}; HSTS ${h("strict-transport-security") ? "present" : "absent"}; nosniff ${h("x-content-type-options") ?? "absent"}; CSP ${h("content-security-policy") ? "present" : "absent"}; X-Frame-Options ${h("x-frame-options") ?? "absent"}`,
    "X-Powered-By: Express; none of the others", "helmet(), with a strict JSON-API Content-Security-Policy (looser only for /docs).");
}
{
  const reads = await pool(Array.from({ length: 400 }, (_, i) => i), 25, () => call(A, "GET", "/restaurants").then((r) => r.status));
  const bad = reads.filter((s) => s !== 200).length;
  add("x2", "API4", "400 GET /restaurants in under a minute", "Still fine (no customer is inconvenienced)", bad === 0,
    `${reads.length - bad} x 200, ${bad} other`, "200 (nothing limited it)", "The global limit is generous: 600 a minute per address and route.");
}
{
  const reads = await pool(Array.from({ length: 700 }, (_, i) => i), 25, () => call(A, "GET", "/health").then((r) => r.status));
  const bad = reads.filter((s) => s !== 200).length;
  add("x3", "API4", "700 GET /health in under a minute", "Never limited (a load balancer polls it)", bad === 0,
    `${reads.length - bad} x 200, ${bad} other`, "no /health route existed", "Added /health with @SkipThrottle().");
}
{
  const r = await call(B, "POST", "/restaurants", { token: staff, body: { name: "<script>fetch('//evil')</script>", area: "Bole" } });
  add("x4", "API3", "Create a restaurant named <script>fetch('//evil')</script>", "400: the name is constrained, not escaped", r.status === 400,
    `${r.status}: ${JSON.stringify(r.json?.message)}`, "201: the script tag was stored and would be served to every client",
    "Names accept letters, digits, spaces and . , ' & ( ) - only. The API constrains input; it does not HTML-escape stored data.");
}
{
  const r = await call(B, "POST", "/auth/login", { raw: "{not json", headers: { "Content-Type": "application/json" } });
  add("x5", "API8", "POST a malformed JSON body", "400 in the standard shape", r.status === 400 && fiveFields(r.json) && !leaksStack(r.text),
    `${r.status}: ${JSON.stringify(r.json?.message)}`, "not measured: the same unmapped body-parser path as row 4", "Mapped by the error filter.");
}
{
  const r = await call(B, "POST", "/dishes", { token: staff, body: { id: 999, name: "Tibs", priceSantim: 15000, restaurantId: 1 } });
  add("x6", "API3", "Create a dish and choose its own id", "400: id is not a writable field", r.status === 400 && /id/.test(JSON.stringify(r.json?.message)),
    `${r.status}: ${JSON.stringify(r.json?.message)}`, "400 (forbidNonWhitelisted)", "Both create methods now assign every field by name instead of spreading the body.");
}

{
  const r = await call(B, "POST", "/restaurants", { token: almaz, body: { name: "Almaz Cafe", area: "Bole" } });
  add("x7", "API5", "A customer adds a restaurant (POST /restaurants)", "403: not staff and not the owning restaurant", r.status === 403, `${r.status}: ${JSON.stringify(r.json?.message)}`,
    "201 for ANY logged-in user: found by the Day 63 route audit", "@Roles(\"staff\") on POST /restaurants.");
}
{
  const r = await call(B, "POST", "/dishes", { token: almaz, body: { name: "Free Dish", priceSantim: 100, restaurantId: 1 } });
  add("x8", "API5", "A customer adds a dish to a menu (POST /dishes)", "403: staff only", r.status === 403, `${r.status}: ${JSON.stringify(r.json?.message)}`,
    "201 for ANY logged-in user: found by the Day 63 route audit", "@Roles(\"staff\", \"restaurant\") plus MenuPolicy restricts restaurant accounts to their own menu.");
}


 // 11  API1/API5: a restaurant user must not edit another restaurant's dish
{
  const r = await call(B, "PATCH", "/dishes/3", { token: yod, body: { priceSantim: 1 } });
  add(11, "API1, API5", "Yod changes a dish on Kategna's menu (PATCH /dishes/3)", "403: the authenticated restaurant user does not own this dish",
    r.status === 403 && fiveFields(r.json), `${r.status}: ${JSON.stringify(r.json?.message)}`,
    "No PATCH route existed on Day 63. Day 72 added DishPolicy and DishManageGuard.",
    "DishManageGuard loads the dish and DishPolicy compares its restaurantId with the authenticated restaurant's id; this implementation answers 403.");
}

// 12  API3: the new PATCH DTO must reject a parent-id mass assignment
{
  const r = await call(B, "PATCH", "/dishes/1", {
    token: yod,
    body: { name: "Doro Wat", priceSantim: 500, restaurantId: 2 },
  });
  const message = JSON.stringify(r.json?.message ?? "");
  add(12, "API3", "PATCH a dish while attempting to move it with restaurantId", "400: restaurantId is not a writable property",
    r.status === 400 && /restaurantId/.test(message) && fiveFields(r.json),
    `${r.status}: ${message}`,
    "The PATCH route did not exist before Day 72.",
    "UpdateDishDto declares only name and priceSantim; the global edge-validation pipe forbids undeclared properties.");
}

// 13  API1/API8: enumerate public restaurant-menu parents; missing IDs must be clean 404s, never 500s
{
  const ids = Array.from({ length: 200 }, (_, i) => i + 1);
  const results = await pool(ids, 20, async (id) => ({
    id,
    status: (await call(B, "GET", `/restaurants/${id}/dishes`)).status,
  }));
  const valid = results.filter((r) => r.id <= 4 && r.status === 200).length;
  const missing = results.filter((r) => r.id > 4 && r.status === 404).length;
  const unexpected = results.filter((r) => (r.id <= 4 && r.status !== 200) || (r.id > 4 && r.status !== 404));
  const serverErrors = results.filter((r) => r.status >= 500);
  add(13, "API1, API8", "Enumerate GET /restaurants/1..200/dishes", "200 for four seeded restaurants; 404 for missing IDs; zero 500s",
    valid === 4 && missing === 196 && unexpected.length === 0 && serverErrors.length === 0,
    `${valid} existing parents returned 200; ${missing} missing parents returned 404; ${serverErrors.length} server errors; ${unexpected.length} other unexpected responses`,
    "The nested menu route existed on Day 70; it already checks the parent before returning a page.",
    "Re-run after Day 72 to prove the route still handles missing parents cleanly.");
}

// ---------- report
const pad = (s, n) => String(s).padEnd(n);
console.log("");
for (const r of rows) console.log(`${r.pass ? "PASS" : "FAIL"}  ${pad(r.n, 3)} ${pad(r.item, 10)} ${r.attack}\n          expected: ${r.expected}\n          actual:   ${r.actual}`);
const failed = rows.filter((r) => !r.pass).length;
console.log(`\n${rows.length - failed} of ${rows.length} behaved as expected`);

if (WRITE) {
  const cell = (value) => String(value).replace(/\|/g, "\\|").replace(/\n/g, " ");
  const original = rows.filter((r) => typeof r.n === "number" && r.n <= 10);
  const day73 = rows.filter((r) => typeof r.n === "number" && r.n >= 11 && r.n <= 13);
  const extra = rows.filter((r) => typeof r.n !== "number");
  const table = (list) => [
    "| # | Item | Attack | Should be | Before today | What actually happened (this run) | Changed |",
    "|---|---|---|---|---|---|---|",
    ...list.map((r) => "| " + r.n + " | " + cell(r.item) + " | " + cell(r.attack) + " | " + cell(r.expected) + " | " + cell(r.before) + " | " + (r.pass ? "OK" : "**FAILED**") + ": " + cell(r.actual) + " | " + cell(r.changed) + " |"),
  ].join("\n");
  const stamp = new Date().toISOString();
  const entry = [
    "## Day 73 security re-run — " + stamp,
    "",
    "The ten original attacks were re-run against the Day 72/73 application, followed by three checks for the new surface area. Results below are copied from this execution; a failed row is not silently changed to pass.",
    "",
    "### Original attacks 1–10",
    table(original),
    "",
    "### New Day 73 attacks 11–13",
    table(day73),
    "",
    "### Extra checks",
    table(extra),
    "",
  ].join("\n");
  const previous = readFileSync("SECURITY.md", "utf8");
  writeFileSync("SECURITY.md", previous.trimEnd() + "\n\n" + entry);
  console.log("\nAppended the dated Day 73 run to SECURITY.md; the Day 63 evidence was preserved.");
}
process.exit(failed ? 1 : 0);

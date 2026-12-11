// The Day 66 WebSocket matrix. Run by ws-matrix.sh, which starts the server and passes BASE, SEED_PASSWORD, JWT_ACCESS_SECRET and LOGFILE.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(process.cwd() + "/");
const { io } = require("socket.io-client");
const jwt = require("jsonwebtoken");
const { BASE, SEED_PASSWORD: SEED, JWT_ACCESS_SECRET: SECRET, LOGFILE } = process.env;
const API = BASE + "/api/v1";

let pass = 0, fail = 0;
const check = (name, ok, detail = "") => { if (ok) { pass++; console.log("PASS  " + name); } else { fail++; console.log(`FAIL  ${name}   (${detail})`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function http(method, path, token, body) {
  const res = await fetch(API + path, { method, headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let json; try { json = await res.json(); } catch { /* 204 */ }
  return { status: res.status, json };
}
const login = async (email) => (await http("POST", "/auth/login", null, { email, password: SEED })).json;
const newOrder = async (token) => (await http("POST", "/orders", token, { customer: "Almaz Bekele", area: "Bole", restaurantId: 1, paymentMethod: "CASH", lines: [{ dishId: 1, quantity: 1 }] })).json.id;
const patch = (id, status, token) => http("PATCH", `/orders/${id}/status`, token, { status });

function open(auth, opts = {}) {
  const socket = io(BASE + "/orders", { auth, transports: ["websocket"], reconnection: false, ...opts });
  const seen = [];
  socket.onAny((name, ...args) => seen.push({ name, args }));
  return {
    socket, seen,
    closed: new Promise((resolve) => socket.on("disconnect", (reason) => resolve(reason))),
    failed: new Promise((resolve) => socket.on("connect_error", (error) => resolve(error))),
    ready: new Promise((resolve) => socket.on("connect", () => resolve(true))),
  };
}
const within = (promise, ms, fallback) => Promise.race([promise, sleep(ms).then(() => fallback)]);
const ack = (socket, event, data) => within(new Promise((resolve) => socket.emit(event, data, resolve)), 2000, "no ack");
// Look through the WHOLE history of the connection, not only what arrives after this call: an event is usually on the wire before
// the PATCH response is back. Every check matches a unique order id, so an earlier event cannot be mistaken for this one.
async function next(conn, name, ms = 2000, match = () => true) {
  const started = Date.now();
  do {
    const hit = conn.seen.find((e) => e.name === name && match(e.args[0]));
    if (hit) return hit.args[0];
    await sleep(15);
  } while (Date.now() - started < ms);
  return null;
}
// the event must NOT arrive: wait, then look through everything
async function never(conn, name, ms, match = () => true) {
  await sleep(ms);
  return !conn.seen.some((e) => e.name === name && match(e.args[0]));
}
// an event that is already on its way: look from a given position
const count = (conn, name, match = () => true) => conn.seen.filter((e) => e.name === name && match(e.args[0])).length;

const tokens = {};
for (const [who, email] of [["staff", "staff@example.et"], ["almaz", "almaz@example.et"], ["dawit", "dawit@example.et"], ["kebede", "kebede@example.et"]]) tokens[who] = await login(email);

console.log("--- connecting: a token in the handshake, or the socket is closed");
{
  const none = open({}); const r = await within(none.closed, 3000, "still open");
  check("1  no token: the server closes the socket on its own", r === "io server disconnect", r);
  const forged = open({ token: jwt.sign({ sub: "2", email: "almaz@example.et", roles: ["staff"] }, "attacker-secret-attacker-secret-1234", { expiresIn: 900 }) });
  check("2  a forged token (claiming to be staff) is refused", (await within(forged.closed, 3000, "still open")) === "io server disconnect");
  const expired = open({ token: jwt.sign({ sub: "2", email: "almaz@example.et", roles: ["customer"] }, SECRET, { expiresIn: -60 }) });
  check("3  an expired token is refused", (await within(expired.closed, 3000, "still open")) === "io server disconnect");
  const refresh = open({ token: tokens.almaz.refreshToken });
  check("4  a REFRESH token is refused (it has its own secret)", (await within(refresh.closed, 3000, "still open")) === "io server disconnect");
  const good = open({ token: tokens.almaz.accessToken });
  await within(good.ready, 3000, false); await sleep(700);
  check("5  a valid access token connects and STAYS connected", good.socket.connected === true);
  good.socket.close();
}

console.log("--- a room name is not a permission");
const almaz = open({ token: tokens.almaz.accessToken });
const dawit = open({ token: tokens.dawit.accessToken });
const staff = open({ token: tokens.staff.accessToken });
const kebede = open({ token: tokens.kebede.accessToken });
await Promise.all([almaz, dawit, staff, kebede].map((c) => within(c.ready, 3000, false)));
{
  const own = await ack(almaz.socket, "watchOrder", { orderId: 1 });
  check("6  Almaz watches her own order 1: acknowledged", same(own, { status: "watching", orderId: 1 }), JSON.stringify(own));

  const exceptions = () => almaz.seen.filter((e) => e.name === "exception").map((e) => e.args[0]);
  const waitForExceptions = async (n) => { const started = Date.now(); while (exceptions().length < n && Date.now() - started < 2000) await sleep(15); return exceptions()[n - 1] ?? null; };
  almaz.socket.emit("watchOrder", { orderId: 2 }); // Dawit's order
  const stranger = await waitForExceptions(1);
  almaz.socket.emit("watchOrder", { orderId: 9999 }); // no such order
  const missing = await waitForExceptions(2);
  check("7  Almaz cannot watch Dawit's order: NOT_FOUND", stranger && stranger.code === "NOT_FOUND" && stranger.status === "error", JSON.stringify(stranger));
  check("   ...and the error is IDENTICAL to the one for an order that does not exist", same(stranger, missing), JSON.stringify([stranger, missing]));
  await patch(2, "PREPARING", tokens.staff.accessToken); // a real change to Dawit's order
  check("   ...and she hears nothing about it (Dawit, the owner, does: the routing works)", (await never(almaz, "order.status", 700, (e) => e.orderId === 2)) && (await next(dawit, "order.status", 1500, (e) => e.orderId === 2)) !== null);

  almaz.socket.emit("watchOrder", { orderId: "abc" });
  const bad1 = await waitForExceptions(3);
  almaz.socket.emit("watchOrder", { orderId: 1, admin: true });
  const bad2 = await waitForExceptions(4);
  check("8  a malformed or padded message is INVALID_REQUEST, and the input is not echoed", bad1?.code === "INVALID_REQUEST" && bad2?.code === "INVALID_REQUEST" && !JSON.stringify([bad1, bad2]).includes("abc") && !JSON.stringify([bad1, bad2]).includes("admin"), JSON.stringify([bad1, bad2]));
}

console.log("--- a status change appears without a refresh, for the right people only");
{
  const id = await newOrder(tokens.almaz.accessToken);
  await ack(almaz.socket, "watchOrder", { orderId: id });
  const before = Date.now();
  const response = await patch(id, "PREPARING", tokens.staff.accessToken);
  const event = await next(almaz, "order.status", 2000, (e) => e.orderId === id);
  const latency = Date.now() - before;
  check("9  PATCH /orders/:id/status -> the owner receives order.status", response.status === 200 && event && event.status === "PREPARING", JSON.stringify(event));
  check("   ...within half a second", event && latency < 500, latency + " ms");
  check("   ...as the minimum: an id, a status and a timestamp, nothing else", event && same(Object.keys(event).sort(), ["at", "orderId", "status"]) && new Date(event.at).toISOString() === event.at, JSON.stringify(event));
  check("   ...and a stranger (Dawit) receives nothing", await never(dawit, "order.status", 600, (e) => e.orderId === id));
  check("   ...and neither does staff (staff watch only what they ask for)", await never(staff, "order.status", 100, (e) => e.orderId === id));

  const cancelled = await http("DELETE", `/orders/${id}`, tokens.staff.accessToken);
  const cancelEvent = await next(almaz, "order.cancelled", 2000, (e) => e.orderId === id);
  check("10 DELETE -> the owner receives order.cancelled", cancelled.status === 204 && cancelEvent && same(Object.keys(cancelEvent).sort(), ["at", "orderId"]), JSON.stringify(cancelEvent));
  const gone = await http("DELETE", `/orders/${id}`, tokens.staff.accessToken);
  check("    deleting an order that is already gone is still 204, and tells nobody", gone.status === 204 && (await never(almaz, "order.cancelled", 500, (e) => e.orderId === id && true) || count(almaz, "order.cancelled", (e) => e.orderId === id) === 1));

  const moved = await patch(4, "ON_THE_WAY", tokens.staff.accessToken); // Almaz's order 4, assigned to Kebede
  const toCourier = await next(kebede, "order.status", 2000, (e) => e.orderId === 4);
  const toOwner = await next(almaz, "order.status", 2000, (e) => e.orderId === 4);
  check("11 an assigned order reaches its courier AND its customer (their user rooms), without either asking", moved.status === 200 && toCourier?.status === "ON_THE_WAY" && toOwner?.status === "ON_THE_WAY", JSON.stringify([toCourier, toOwner]));
  check("    ...and not the other customer", await never(dawit, "order.status", 400, (e) => e.orderId === 4));
}

console.log("--- several devices, one event");
{
  const id = await newOrder(tokens.almaz.accessToken);
  const phone = open({ token: tokens.almaz.accessToken });
  const tablet = open({ token: tokens.almaz.accessToken });
  await Promise.all([phone.ready, tablet.ready]);
  await ack(phone.socket, "watchOrder", { orderId: id }); // the phone is in the order room AND the user room
  await patch(id, "PREPARING", tokens.staff.accessToken);
  await sleep(500);
  check("12 both of Almaz's devices hear it", count(phone, "order.status", (e) => e.orderId === id) >= 1 && count(tablet, "order.status", (e) => e.orderId === id) >= 1);
  check("    ...and a device in two of the rooms hears it ONCE, not twice", count(phone, "order.status", (e) => e.orderId === id) === 1, String(count(phone, "order.status", (e) => e.orderId === id)));
  phone.socket.close(); tablet.socket.close();
}

console.log("--- the connection will drop: rooms live on the server");
{
  const id = await newOrder(tokens.almaz.accessToken);
  const first = open({ token: tokens.staff.accessToken });
  await first.ready; await ack(first.socket, "watchOrder", { orderId: id });
  first.socket.close(); await sleep(200);
  const second = open({ token: tokens.staff.accessToken }); // a reconnect: a NEW socket, in no order room
  await second.ready;
  await patch(id, "PREPARING", tokens.staff.accessToken);
  check("13 after a reconnect the client is in NO order room until it re-joins (so it must re-join, and re-fetch)", await never(second, "order.status", 700, (e) => e.orderId === id));
  await ack(second.socket, "watchOrder", { orderId: id });
  await patch(id, "ON_THE_WAY", tokens.staff.accessToken);
  check("    ...and hears the next change once it has", (await next(second, "order.status", 2000, (e) => e.orderId === id))?.status === "ON_THE_WAY");
  second.socket.close();
}

console.log("--- limits");
{
  let ids = (await http("GET", "/orders?limit=50", tokens.staff.accessToken)).json.items.map((o) => o.id);
  while (ids.length < 21) ids.push(await newOrder(tokens.almaz.accessToken));
  const watcher = open({ token: tokens.staff.accessToken }); await watcher.ready;
  let ok = 0;
  for (const id of ids.slice(0, 20)) if (same(await ack(watcher.socket, "watchOrder", { orderId: id }), { status: "watching", orderId: id })) ok++;
  watcher.socket.emit("watchOrder", { orderId: ids[20] });
  const refused = await next(watcher, "exception");
  check("14 a socket may watch 20 orders: the 21st is TOO_MANY_WATCHES", ok === 20 && refused?.code === "TOO_MANY_WATCHES", `${ok} acks, ${JSON.stringify(refused)}`);
  watcher.socket.close();

  const big = open({ token: tokens.almaz.accessToken }); await big.ready;
  big.socket.emit("watchOrder", { orderId: 1, pad: "x".repeat(40_000) });
  const reason = await within(big.closed, 3000, "still open");
  check("15 a 40 KB message closes the connection (the buffer is capped at 16 KB)", reason !== "still open", reason);
}

console.log("--- a socket never outlives its token");
{
  const short = open({ token: jwt.sign({ sub: "2", email: "almaz@example.et", roles: ["customer"] }, SECRET, { expiresIn: 2 }) });
  const up = await within(short.ready, 3000, false);
  const told = await next(short, "auth.expired", 5000);
  const reason = await within(short.closed, 3000, "still open");
  check("16 a token that expires mid-connection: the client is told (auth.expired), then closed", up && told?.code === "UNAUTHENTICATED" && reason === "io server disconnect", JSON.stringify([up, told, reason]));
}

console.log("--- origins (CORS does not stop a WebSocket upgrade)");
{
  const evil = open({ token: tokens.almaz.accessToken }, { extraHeaders: { Origin: "https://evil.example" } });
  const error = await within(evil.failed, 3000, null);
  check("17 a socket from https://evil.example is refused at the handshake", error !== null && evil.socket.connected === false, String(error));
  evil.socket.close();
  const friend = open({ token: tokens.almaz.accessToken }, { extraHeaders: { Origin: "http://localhost:5173" } });
  check("18 a socket from the listed frontend origin connects", (await within(friend.ready, 3000, false)) === true);
  friend.socket.close();
  const same_origin = open({ token: tokens.almaz.accessToken }, { extraHeaders: { Origin: BASE } });
  check("19 a socket from the API's own origin (the test page) connects", (await within(same_origin.ready, 3000, false)) === true);
  same_origin.socket.close();
}

for (const c of [almaz, dawit, staff, kebede]) c.socket.close();
await sleep(300);

console.log("--- what the server log says");
{
  const log = readFileSync(LOGFILE, "utf8");
  check("20 connections are logged with ids ('connected user=2') and refusals are logged", /connected user=2 socket=/.test(log) && (log.match(/refused socket=/g) ?? []).length >= 4);
  check("21 no log line contains an email address or an access token", !/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(log) && !log.includes(tokens.almaz.accessToken.slice(0, 30)));
  check("22 a refused watch is logged truthfully, while the client was told only 'not found'", /watch refused user=2 order=2/.test(log));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

#!/usr/bin/env node
import { readFile } from "node:fs/promises";

const baseUrl = (process.env.BASE_URL ?? "http://127.0.0.1:3000/api/v1").replace(/\/$/, "");
const password = process.env.TEST_PASSWORD;
const logPath = process.env.APP_LOG ?? "/tmp/addis-eats-day73.log";
const requestId = process.env.REQUEST_ID ?? "day74-capstone-order-trace";

if (!password || password.length < 10) {
  throw new Error("Set TEST_PASSWORD to the development SEED_PASSWORD before running this check.");
}

async function jsonRequest(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, options);
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

const login = await jsonRequest("/auth/login", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: "almaz@example.et", password }),
});
if (login.response.status !== 200 || typeof login.body.accessToken !== "string") {
  throw new Error(`Almaz login failed with HTTP ${login.response.status}; check TEST_PASSWORD against SEED_PASSWORD.`);
}

const order = await jsonRequest("/orders", {
  method: "POST",
  headers: {
    "content-type": "application/json",
    authorization: `Bearer ${login.body.accessToken}`,
    "x-request-id": requestId,
  },
  body: JSON.stringify({
    customer: "Almaz Bekele",
    area: "Bole",
    restaurantId: 1,
    paymentMethod: "CASH",
    lines: [{ dishId: 1, quantity: 1 }],
  }),
});
if (order.response.status !== 201) {
  throw new Error(`Order creation failed with HTTP ${order.response.status}; inspect the API log without printing credentials.`);
}
if (order.response.headers.get("x-request-id") !== requestId) {
  throw new Error("The response did not echo the supplied x-request-id.");
}

const expectedMessages = [
  "request completed",
  "order created",
  "confirmation queued",
  "job started",
  "confirmation sent",
  "job completed: order-confirmed",
];
const deadline = Date.now() + 20_000;
let traceLines = [];
let logText = "";

while (Date.now() < deadline) {
  try {
    logText = await readFile(logPath, "utf8");
  } catch {
    logText = "";
  }
  traceLines = logText.split(/\r?\n/).filter((line) => line.includes(`"requestId":"${requestId}"`));
  if (expectedMessages.every((message) => traceLines.some((line) => line.includes(message)))) break;
  await new Promise((resolve) => setTimeout(resolve, 200));
}

const missing = expectedMessages.filter((message) => !traceLines.some((line) => line.includes(message)));
if (missing.length > 0) {
  throw new Error(`The request trace is incomplete. Missing log events: ${missing.join(", ")}. Inspect ${logPath}.`);
}

// Check the complete application log, not only the trace, for common credential/contact leaks.
const sensitivePatterns = [
  /eyJ[A-Za-z0-9_-]{10,}\./,                         // JWT-shaped token
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,    // email address
  /\+251\d{9}\b/,                                  // international Ethiopian phone
  /\b09\d{8}\b/,                                   // local Ethiopian mobile
];
if (sensitivePatterns.some((pattern) => pattern.test(logText))) {
  throw new Error("A token, email address or phone number appears in the application log. Review redaction before assessment.");
}

// Delete the demonstration order after its confirmation has been delivered. It was created by Almaz
// and is still PENDING, so the normal owner-cancel policy allows this cleanup before later regression tests.
const cleanup = await fetch(`${baseUrl}/orders/${order.body.id}`, {
  method: "DELETE",
  headers: { authorization: `Bearer ${login.body.accessToken}` },
});
if (cleanup.status !== 204) {
  throw new Error(`The demonstration order could not be cleaned up (HTTP ${cleanup.status}).`);
}

console.log(`PASS: order request ${requestId} is traceable through HTTP, queue, worker and email delivery.`);
console.log(`PASS: ${expectedMessages.length} expected log events share one requestId; no token, email or phone was found in the application log.`);
console.log(`Order id: ${order.body.id}; log file: ${logPath}`);

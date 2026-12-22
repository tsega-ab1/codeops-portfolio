#!/usr/bin/env bash
# Day 66 - WebSockets & real-time, on top of Day 65.
# Run it from INSIDE day66/addis-eats-api/ (a copy of day65/addis-eats-api):   bash day66-realtime.sh
set -e
[ -f src/notifications/notifications.service.ts ] && [ -f src/orders/orders.service.ts ] || { echo "Run this inside day66/addis-eats-api (a copy of Day 65)."; exit 1; }
mkdir -p src/realtime/dto public/live scripts

echo "installing socket.io, the Nest gateway packages and the event emitter..."
npm install @nestjs/websockets@^10 @nestjs/platform-socket.io@^10 socket.io @nestjs/event-emitter@^2 --no-audit --no-fund > /dev/null 2>&1 || { echo "npm install failed: are you online?"; exit 1; }
npm install -D socket.io-client --no-audit --no-fund > /dev/null 2>&1 || { echo "npm install of socket.io-client failed"; exit 1; }

# ------------------------------------------------------------------ 1. the service says WHAT HAPPENED; it never learns what a socket is
cat > src/orders/order.events.ts << 'EOF'
import type { Order } from "./order.types.js";

// In-process application events (not the public socket contract: that is realtime/events.ts).
// OrdersService emits these and forgets. The gateway listens, and so could a mailer or an SMS sender: adding a listener
// changes nothing else, and neither side imports the other (so there is no circular dependency and no forwardRef).
// It is an in-memory bus: gone if the instance restarts, and not a queue (Day 68 adds a durable one).
export const ORDER_DOMAIN_EVENTS = {
  statusChanged: "order.status.changed",
  cancelled: "order.cancelled",
} as const;

export interface OrderStatusChanged {
  order: Order;
}
export interface OrderCancelled {
  order: Order; // the order as it was, so listeners still know who owned it
}
EOF

# ------------------------------------------------------------------ 2. the public real-time contract (an API too: add to it, never take away)
cat > src/realtime/events.ts << 'EOF'
import type { OrderStatus } from "../orders/order.types.js";

// THE SOCKET CONTRACT. It is an API like the HTTP one, but there is no /v1 to hide behind: ADD fields, never rename or remove.
// Events are named after what HAPPENED, not after what a screen should do, so a kitchen tablet and a phone can listen to the same feed.
// Payloads are the minimum (ids and a timestamp): a client that needs more calls GET /orders/:id, which is the truth.

export const ORDER_EVENTS = {
  status: "order.status",
  cancelled: "order.cancelled",
} as const;

export interface OrderStatusEvent {
  orderId: number;
  status: OrderStatus;
  at: string; // ISO 8601: events can arrive late, so say when it happened
}
export interface OrderCancelledEvent {
  orderId: number;
  at: string;
}

// What a client may send
export const CLIENT_MESSAGES = { watchOrder: "watchOrder", unwatchOrder: "unwatchOrder" } as const;

// Sent just before the server closes a socket whose access token has expired: refresh the token, then reconnect
export const AUTH_EXPIRED_EVENT = "auth.expired";

// Sockets have no status codes, so we invent the equivalent: one shape, sent as an `exception` event
export type WsErrorCode = "UNAUTHENTICATED" | "INVALID_REQUEST" | "NOT_FOUND" | "TOO_MANY_WATCHES";
export interface WsErrorPayload {
  status: "error";
  code: WsErrorCode;
  message: string;
}

// Room names are labels, not permissions: type:id, consistently
export const rooms = {
  user: (id: number): string => `user:${id}`, // every device a person has open
  restaurant: (id: number): string => `restaurant:${id}`, // every device signed in for one restaurant
  order: (id: number): string => `order:${id}`, // whoever is looking at one order RIGHT NOW (joined on request, after the policy)
} as const;

export const MAX_WATCHED_ORDERS = 20; // a socket may watch this many orders at once (a screen shows one or a few)
EOF

cat > src/realtime/origin.ts << 'EOF'
// CORS does NOT apply to a WebSocket upgrade: a page on any site can try to open a socket to us. So we check the Origin ourselves.
// A browser always sends Origin on an upgrade. A non-browser client (a server, curl, a test script) sends none, and gains nothing
// by lying: our sockets are authenticated by a token in the handshake payload, never by a cookie the browser would attach on its own.
export function isAllowedOrigin(origin: string | undefined, host: string | undefined, allowed: readonly string[]): boolean {
  if (origin === undefined || origin === "") return true;
  if (allowed.includes(origin)) return true;
  if (host !== undefined) {
    try {
      if (new URL(origin).host === host) return true; // the page and the API are on the same host (the development test page)
    } catch {
      return false;
    }
  }
  return false;
}
EOF

# ------------------------------------------------------------------ 3. the token, verified the same way as Day 61, but from the handshake
cat > src/realtime/ws-auth.service.ts << 'EOF'
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import type { Socket } from "socket.io";
import type { AuthenticatedUser, Role } from "../common/auth/auth.types.js";

export interface SocketUser extends AuthenticatedUser {
  expiresAt: number; // ms since the epoch: the moment the token this socket came in with expires
}

interface Claims {
  sub: string;
  email: string;
  roles: Role[];
  restaurantId?: number;
  exp: number;
}

@Injectable()
export class WsAuthService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  // The client sends the access token in the handshake AUTH PAYLOAD:   io(url, { auth: { token } })
  // NOT in the query string: that ends up in access logs, proxy logs and browser history (Day 61's point about tokens in URLs).
  // It is the identical Day 61 access token, verified identically: same secret, algorithm pinned. A refresh token has a different
  // secret, so it fails here too. Returns null for anything wrong: missing, malformed, forged, expired.
  async fromHandshake(client: Socket): Promise<SocketUser | null> {
    const token = (client.handshake.auth as { token?: unknown } | undefined)?.token;
    if (typeof token !== "string" || token === "") return null;

    try {
      const claims = await this.jwt.verifyAsync<Claims>(token, {
        secret: this.config.getOrThrow<string>("JWT_ACCESS_SECRET"),
        algorithms: ["HS256"],
      });
      const id = Number(claims.sub);
      if (!Number.isInteger(id) || !Array.isArray(claims.roles) || typeof claims.exp !== "number") return null;
      return {
        id,
        email: claims.email,
        roles: claims.roles,
        ...(claims.restaurantId !== undefined ? { restaurantId: claims.restaurantId } : {}),
        expiresAt: claims.exp * 1000,
      };
    } catch {
      return null; // expired, forged, or malformed: the caller does not learn which
    }
  }
}
EOF

cat > src/realtime/dto/watch-order.dto.ts << 'EOF'
import { IsInt, Min } from "class-validator";

// The global ValidationPipe from main.ts applies to HTTP only. A gateway needs its own, or this is a type annotation with nothing behind it.
export class WatchOrderDto {
  @IsInt()
  @Min(1)
  orderId!: number;
}
EOF

# ------------------------------------------------------------------ 4. the gateway
cat > src/realtime/orders.gateway.ts << 'EOF'
import type { IncomingMessage } from "node:http";
import { Logger, UsePipes, ValidationPipe } from "@nestjs/common";
import { OnEvent } from "@nestjs/event-emitter";
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from "@nestjs/websockets";
import type { Namespace, Socket } from "socket.io";
import type { AuthenticatedUser } from "../common/auth/auth.types.js";
import { OrderPolicy } from "../common/policies/order.policy.js";
import { corsOrigins } from "../config/security.config.js";
import { OrderNotFoundError } from "../orders/order.errors.js";
import { ORDER_DOMAIN_EVENTS } from "../orders/order.events.js";
import type { OrderCancelled, OrderStatusChanged } from "../orders/order.events.js";
import type { Order } from "../orders/order.types.js";
import { OrdersService } from "../orders/orders.service.js";
import { WatchOrderDto } from "./dto/watch-order.dto.js";
import { AUTH_EXPIRED_EVENT, CLIENT_MESSAGES, MAX_WATCHED_ORDERS, ORDER_EVENTS, rooms } from "./events.js";
import type { OrderCancelledEvent, OrderStatusEvent, WsErrorCode } from "./events.js";
import { isAllowedOrigin } from "./origin.js";
import { WsAuthService } from "./ws-auth.service.js";
import type { SocketUser } from "./ws-auth.service.js";

// Sockets have no status codes and no Day 58 error contract: this is the equivalent we invent. WsException is sent to that one
// client as an `exception` event with exactly this body.
export const wsError = (code: WsErrorCode, message: string): WsException => new WsException({ status: "error", code, message });

// A message body is validated here, not by main.ts's global pipe. A failure never echoes what was wrong with the input.
export const wsValidationPipe = (): ValidationPipe =>
  new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, exceptionFactory: () => wsError("INVALID_REQUEST", "Invalid message") });

const MAX_TIMER_MS = 2 ** 31 - 1;

interface SocketData {
  user?: AuthenticatedUser;
  expiresAt?: number;
  watching?: Set<number>;
  expiryTimer?: NodeJS.Timeout;
}

@UsePipes(wsValidationPipe())
@WebSocketGateway({
  namespace: "/orders", // keeps this gateway's events apart from any other
  // The gateway has its OWN cors setting: it does not inherit the one from main.ts, and the default accepts every origin.
  // credentials stays false: the token travels in the handshake payload, never in a cookie.
  cors: { origin: (origin: string, callback: (error: Error | null, allow?: boolean) => void) => callback(null, isAllowedOrigin(origin, undefined, corsOrigins())), credentials: false },
  // CORS is a browser rule for HTTP and does not stop a WebSocket upgrade, so the Origin is checked here as well
  allowRequest: (req: IncomingMessage, callback: (error: string | null | undefined, success: boolean) => void) =>
    callback(null, isAllowedOrigin(req.headers.origin, req.headers.host, corsOrigins())),
  maxHttpBufferSize: 16 * 1024, // our messages are tiny: a client cannot make us buffer a megabyte (API4)
})
export class OrdersGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() private readonly server!: Namespace;
  private readonly logger = new Logger("OrdersGateway");

  constructor(
    private readonly auth: WsAuthService,
    private readonly orders: OrdersService,
    private readonly policy: OrderPolicy,
  ) {}

  // ---- connecting: guards do NOT run on connect, so authentication is manual, here, and it is the only authentication a socket gets
  async handleConnection(client: Socket): Promise<void> {
    const authenticated = await this.auth.fromHandshake(client);
    if (!authenticated) {
      this.logger.warn(`refused socket=${client.id}: no valid token`);
      client.disconnect(true); // true: close the underlying connection too, so no unauthorised socket is left half-open
      return;
    }

    const { expiresAt, ...user } = authenticated;
    const data = client.data as SocketData;
    data.user = user; // the socket's nearest thing to req.user
    data.expiresAt = expiresAt;
    data.watching = new Set<number>();

    await client.join(rooms.user(user.id)); // every device this person has open
    if (user.roles.includes("restaurant") && user.restaurantId !== undefined) {
      await client.join(rooms.restaurant(user.restaurantId)); // a kitchen tablet joins its own restaurant
    }
    // order:N is NOT joined here: a customer may have two hundred past orders. They ask for the one on screen, after the policy.

    // A socket authenticates ONCE, so without this a token that expires 15 minutes into a two-hour connection would stay good for
    // the whole connection (and a demoted user would keep receiving events). The socket never outlives the token it came in with:
    // the client is told, closes, refreshes its token and reconnects.
    const timer = setTimeout(() => {
      client.emit(AUTH_EXPIRED_EVENT, { status: "error", code: "UNAUTHENTICATED", message: "The access token has expired: refresh it and reconnect" });
      client.disconnect(true);
    }, Math.min(Math.max(0, expiresAt - Date.now()), MAX_TIMER_MS));
    timer.unref();
    data.expiryTimer = timer;

    this.logger.log(`connected user=${user.id} socket=${client.id}`); // ids, never an address
  }

  handleDisconnect(client: Socket): void {
    clearTimeout((client.data as SocketData).expiryTimer);
    this.logger.log(`disconnected socket=${client.id}`);
  }

  // ---- messages in. Returning a plain object is the ACKNOWLEDGEMENT the client can wait for. (Do not return { event, data }: Nest
  // treats an `event` key as "emit this event instead of acknowledging".)
  @SubscribeMessage(CLIENT_MESSAGES.watchOrder)
  async watchOrder(@ConnectedSocket() client: Socket, @MessageBody() body: WatchOrderDto): Promise<{ status: "watching"; orderId: number }> {
    const { user, watching } = this.requireUser(client);

    // A room name is not a permission, it is only hard to guess: Day 62's policy decides, and it knows nothing about sockets
    const order = this.readable(user, body.orderId);
    if (watching.size >= MAX_WATCHED_ORDERS && !watching.has(order.id)) {
      throw wsError("TOO_MANY_WATCHES", `You can watch at most ${MAX_WATCHED_ORDERS} orders at once: unwatch one first`);
    }
    await client.join(rooms.order(order.id));
    watching.add(order.id);
    return { status: "watching", orderId: order.id };
  }

  @SubscribeMessage(CLIENT_MESSAGES.unwatchOrder)
  async unwatchOrder(@ConnectedSocket() client: Socket, @MessageBody() body: WatchOrderDto): Promise<{ status: "unwatched"; orderId: number }> {
    const { watching } = this.requireUser(client);
    await client.leave(rooms.order(body.orderId)); // leaving matters as much as joining: a navigation does not clean up, a disconnect does
    watching.delete(body.orderId);
    return { status: "unwatched", orderId: body.orderId };
  }

  // ---- events out: the service said WHAT HAPPENED; this decides WHO hears it
  @OnEvent(ORDER_DOMAIN_EVENTS.statusChanged)
  onStatusChanged({ order }: OrderStatusChanged): void {
    const payload: OrderStatusEvent = { orderId: order.id, status: order.status, at: new Date().toISOString() };
    this.toOrderAudience(order).emit(ORDER_EVENTS.status, payload);
  }

  @OnEvent(ORDER_DOMAIN_EVENTS.cancelled)
  onCancelled({ order }: OrderCancelled): void {
    const payload: OrderCancelledEvent = { orderId: order.id, at: new Date().toISOString() };
    this.toOrderAudience(order).emit(ORDER_EVENTS.cancelled, payload);
  }

  // Whoever is watching this order, plus every device of the customer and of the courier. NEVER server.emit: broadcast is a data
  // breach with two users. (Socket.IO delivers once to a socket that is in several of the rooms named in one chain.)
  private toOrderAudience(order: Order): { emit: (event: string, payload: unknown) => unknown } {
    let target = this.server.to(rooms.order(order.id));
    if (order.customerId !== undefined) target = target.to(rooms.user(order.customerId));
    if (order.courierId !== undefined) target = target.to(rooms.user(order.courierId));
    return target;
  }

  private requireUser(client: Socket): { user: AuthenticatedUser; watching: Set<number> } {
    const { user, expiresAt, watching } = client.data as SocketData;
    if (!user || !watching || expiresAt === undefined) throw wsError("UNAUTHENTICATED", "Not authenticated"); // a message that beat handleConnection
    if (Date.now() >= expiresAt) {
      client.disconnect(true); // belt and braces: the timer should have closed it already
      throw wsError("UNAUTHENTICATED", "The access token has expired: refresh it and reconnect");
    }
    return { user, watching };
  }

  // "Not found", never "not yours": Day 62's 403-against-404 argument, in a place with no status codes. A missing order and a
  // stranger's order produce IDENTICAL errors; the truth goes in the log.
  private readable(user: AuthenticatedUser, id: number): Order {
    let order: Order;
    try {
      order = this.orders.find(id);
    } catch (error) {
      if (error instanceof OrderNotFoundError) throw wsError("NOT_FOUND", "Order not found");
      throw error;
    }
    if (!this.policy.can(user, "read", order)) {
      this.logger.warn(`watch refused user=${user.id} order=${id}: not theirs to see (answered NOT_FOUND)`);
      throw wsError("NOT_FOUND", "Order not found");
    }
    return order;
  }
}
EOF

cat > src/realtime/realtime.module.ts << 'EOF'
import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { OrdersModule } from "../orders/orders.module.js";
import { OrdersGateway } from "./orders.gateway.js";
import { WsAuthService } from "./ws-auth.service.js";

// A gateway is an ordinary provider: it injects OrdersService and the policy like anything else.
// OrdersModule does NOT import this module: orders emit application events and never learn that a socket exists.
@Module({
  imports: [OrdersModule, JwtModule.register({})], // the secret is passed per verify, from configuration
  providers: [WsAuthService, OrdersGateway],
})
export class RealtimeModule {}
EOF

# ------------------------------------------------------------------ 5. wiring, and the global machinery that was built for HTTP

node - << 'NODE'
const fs = require("fs");
const edit = (f, fn) => { const t = fs.readFileSync(f, "utf8"); const r = fn(t); fs.writeFileSync(f, r); console.log(r === t ? "already " + f : "edited  " + f); };
const must = (t, from, to, what) => { if (!t.includes(from)) throw new Error("anchor not found for " + what); return t.replace(from, to); };

edit("src/app.module.ts", (t) => t.includes("RealtimeModule") ? t : (() => {
  t = must(t, 'import { HealthModule }', 'import { EventEmitterModule } from "@nestjs/event-emitter";\nimport { RealtimeModule } from "./realtime/realtime.module.js";\nimport { HealthModule }', "module imports");
  return must(t, "    StorageModule, // uploaded files, behind an interface\n", "    StorageModule, // uploaded files, behind an interface\n    EventEmitterModule.forRoot(), // the in-process bus between OrdersService and the gateway (not a queue: Day 68)\n    RealtimeModule,\n", "modules array");
})());

edit("src/orders/orders.module.ts", (t) => t.includes("exports:") ? t : must(t, "  ],\n})\nexport class OrdersModule {}", "  ],\n  exports: [OrdersService, OrderPolicy], // the realtime gateway reads orders through the same service and the same policy\n})\nexport class OrdersModule {}", "orders module"));

edit("src/orders/orders.service.ts", (t) => t.includes("EventEmitter2") ? t : (() => {
  t = must(t, 'import { Inject, Injectable } from "@nestjs/common";', 'import { Inject, Injectable } from "@nestjs/common";\nimport { EventEmitter2 } from "@nestjs/event-emitter";', "import");
  t = must(t, 'import { ORDER_REPOSITORY } from "./order.repository.js";', 'import { ORDER_DOMAIN_EVENTS } from "./order.events.js";\nimport type { OrderCancelled, OrderStatusChanged } from "./order.events.js";\nimport { ORDER_REPOSITORY } from "./order.repository.js";', "events import");
  t = must(t, "    private readonly notifications: NotificationsService,\n  ) {}", "    private readonly notifications: NotificationsService,\n    private readonly events: EventEmitter2,\n  ) {}", "constructor");
  t = must(t, '    this.logger.info({ orderId: id, from: order.status, to: next }, "order status changed");\n    return updated;', '    this.logger.info({ orderId: id, from: order.status, to: next }, "order status changed");\n    // Say WHAT HAPPENED and forget. Nothing here knows what a socket is; the gateway (and, later, a mailer) listen.\n    this.events.emit(ORDER_DOMAIN_EVENTS.statusChanged, { order: updated } satisfies OrderStatusChanged);\n    return updated;', "updateStatus");
  return must(t, "  cancel(id: number): void {\n    this.repository.delete(id);\n  }", "  cancel(id: number): void {\n    const existing = this.repository.byId(id);\n    this.repository.delete(id);\n    // only a REAL cancellation is an event: deleting something already gone (idempotent for staff) tells nobody anything\n    if (existing) this.events.emit(ORDER_DOMAIN_EVENTS.cancelled, { order: existing } satisfies OrderCancelled);\n  }", "cancel");
})());

// the test page is served only in development; it needs inline script, so it gets the same looser headers as /docs
edit("src/main.ts", (t) => t.includes("/live/") ? t : (() => {
  t = must(t, 'import { writeFileSync } from "node:fs";', 'import { writeFileSync } from "node:fs";\nimport { join } from "node:path";', "fs import");
  t = must(t, '(req.path.startsWith("/docs") ? docsHeaders : apiHeaders)', '(/^\\/(docs|live)(\\/|$)/.test(req.path) ? docsHeaders : apiHeaders)', "helmet switch");
  return must(t, "  // 3 - a body limit:", `  // 2c - the real-time test page (development only): http://localhost:3000/live/
  if (process.env.NODE_ENV !== "production") {
    app.useStaticAssets(join(process.cwd(), "public", "live"), { prefix: "/live/", index: "index.html", dotfiles: "deny" });
  }

  // 3 - a body limit:`, "static");
})());
NODE
echo "wiring done"

# ------------------------------------------------------------------ 6. the test client: two panes, one account each (served in development only)
cat > public/live/index.html << 'EOF'
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Addis Eats: live orders test client</title>
<style>
  body { font: 15px/1.45 system-ui, "Noto Sans Ethiopic", sans-serif; margin: 0; background: #f7f2e8; color: #2b1a10; }
  header { background: #7a1f1f; color: #f4ead2; padding: 12px 20px; }
  header h1 { font-size: 18px; margin: 0; } header p { margin: 2px 0 0; font-size: 13px; opacity: .85; }
  main { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; padding: 16px; }
  @media (max-width: 800px) { main { grid-template-columns: 1fr; } }
  section { background: #fff; border: 1px solid #e5ddcf; border-radius: 8px; padding: 14px; }
  h2 { margin: 0 0 10px; font-size: 16px; }
  label { display: block; font-size: 12px; color: #6b6257; margin-top: 8px; }
  input { width: 100%; box-sizing: border-box; padding: 6px 8px; border: 1px solid #cfc4b0; border-radius: 4px; font: inherit; }
  .row { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
  button { padding: 6px 12px; border: 0; border-radius: 4px; background: #7a1f1f; color: #f4ead2; font: inherit; cursor: pointer; }
  button.alt { background: #e8a33d; color: #2b1a10; } button:disabled { opacity: .45; cursor: default; }
  .state { margin-top: 10px; font-size: 13px; } .state b { font-weight: 600; }
  .truth { margin-top: 6px; padding: 6px 8px; background: #f4ead2; border-radius: 4px; font-size: 13px; }
  pre { margin: 10px 0 0; height: 230px; overflow: auto; background: #2b1a10; color: #f4ead2; padding: 8px; border-radius: 4px; font: 12px/1.4 ui-monospace, monospace; white-space: pre-wrap; }
  .ev { color: #e8a33d; } .err { color: #ff9b8a; }
</style>
</head>
<body>
<header>
  <h1>Live orders: test client</h1>
  <p>Development only. Log in a different account in each pane (the password is SEED_PASSWORD from your .env), connect, watch an order, then change its status with PATCH /api/v1/orders/:id/status as staff.</p>
</header>
<main id="panes"></main>

<script src="/socket.io/socket.io.js"></script>
<script>
const API = "/api/v1";
const ACCOUNTS = [
  { email: "almaz@example.et", note: "customer (owns orders 1, 4, 8)" },
  { email: "dawit@example.et", note: "customer (owns orders 2, 9, 12)" },
];

ACCOUNTS.forEach((account, index) => pane(account, index));

function pane(account, index) {
  const el = document.createElement("section");
  el.innerHTML = `
    <h2>Pane ${index + 1}: ${account.note}</h2>
    <label>Email</label><input class="email" value="${account.email}">
    <label>Password (SEED_PASSWORD)</label><input class="password" type="password" autocomplete="off">
    <div class="row"><button class="login">1. Log in</button><button class="connect" disabled>2. Connect</button><button class="alt disconnect" disabled>Disconnect</button></div>
    <label>Order id to watch</label><input class="order" type="number" min="1" value="${index === 0 ? 1 : 2}">
    <div class="row"><button class="watch" disabled>Watch order</button><button class="alt unwatch" disabled>Unwatch</button></div>
    <div class="state">Socket: <b class="sock">not connected</b></div>
    <div class="truth">The REST API says: <b class="rest">(nothing fetched yet)</b></div>
    <pre class="log"></pre>`;
  document.getElementById("panes").appendChild(el);
  const $ = (cls) => el.querySelector("." + cls);
  const log = (text, cls) => { const line = document.createElement("div"); if (cls) line.className = cls; line.textContent = new Date().toLocaleTimeString() + "  " + text; $("log").prepend(line); };

  let tokens = null, socket = null;
  const watching = new Set();

  // The REST API is the TRUTH; the socket is only a hint that it changed. After any reconnect, re-join and re-fetch.
  async function refetch(id) {
    const res = await fetch(`${API}/orders/${id}`, { headers: { Authorization: "Bearer " + tokens.accessToken } });
    const body = await res.json();
    $("rest").textContent = res.ok ? `order ${id} is ${body.status}` : `order ${id}: ${res.status} ${body.message}`;
  }

  $("login").onclick = async () => {
    const res = await fetch(`${API}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: $("email").value, password: $("password").value }) });
    const body = await res.json();
    if (!res.ok) return log(`login failed: ${res.status} ${body.message}`, "err");
    tokens = body; log("logged in (the token stays in memory only)"); $("connect").disabled = false;
  };

  function connect() {
    socket = io("/orders", { auth: { token: tokens.accessToken } }); // the token goes in the handshake PAYLOAD, never the URL
    socket.on("connect", async () => {
      $("sock").textContent = "connected (" + socket.id + ")"; log("connected");
      $("disconnect").disabled = false; $("watch").disabled = false; $("unwatch").disabled = false;
      for (const id of watching) { // rooms live on the server: a new connection has none, so re-join what this screen was watching
        socket.emit("watchOrder", { orderId: id }, (ack) => log("re-joined " + JSON.stringify(ack)));
        await refetch(id); // and re-fetch, because events may have been missed while offline
      }
    });
    socket.on("disconnect", (reason) => { $("sock").textContent = "disconnected (" + reason + ")"; log("disconnected: " + reason, "err"); });
    socket.on("connect_error", (e) => log("connect_error: " + e.message, "err"));
    socket.on("exception", (e) => log("exception " + JSON.stringify(e), "err"));
    socket.on("order.status", async (e) => { log("order.status " + JSON.stringify(e), "ev"); await refetch(e.orderId); });
    socket.on("order.cancelled", (e) => log("order.cancelled " + JSON.stringify(e), "ev"));
    socket.on("auth.expired", async () => { // the server closes a socket whose token has expired: refresh, then reconnect
      log("the access token expired: refreshing and reconnecting", "err");
      const res = await fetch(`${API}/auth/refresh`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: tokens.refreshToken }) });
      if (!res.ok) return log("refresh failed: log in again", "err");
      tokens = await res.json(); socket.close(); connect();
    });
  }
  $("connect").onclick = () => { if (socket) socket.close(); connect(); };
  $("disconnect").onclick = () => socket && socket.close();
  $("watch").onclick = () => {
    const id = Number($("order").value);
    socket.emit("watchOrder", { orderId: id }, async (ack) => { log("ack " + JSON.stringify(ack)); watching.add(id); await refetch(id); });
  };
  $("unwatch").onclick = () => {
    const id = Number($("order").value);
    socket.emit("unwatchOrder", { orderId: id }, (ack) => { log("ack " + JSON.stringify(ack)); watching.delete(id); });
  };
}
</script>
</body>
</html>
EOF

# ------------------------------------------------------------------ 7. specs: no sockets, no server (the gateway is a provider, so it is a plain object in a test)
cat > src/realtime/origin.spec.ts << 'EOF'
import { isAllowedOrigin } from "./origin.js";

const allowed = ["http://localhost:5173", "https://addiseats.et"];

describe("isAllowedOrigin (CORS does not stop a WebSocket upgrade, so we check)", () => {
  it("allows a client that sends no Origin: not a browser, so no ambient credentials to abuse", () => {
    expect(isAllowedOrigin(undefined, "localhost:3000", allowed)).toBe(true);
    expect(isAllowedOrigin("", "localhost:3000", allowed)).toBe(true);
  });
  it("allows an origin on the list", () => expect(isAllowedOrigin("https://addiseats.et", "api.addiseats.et", allowed)).toBe(true));
  it("allows the same host (the development test page)", () => expect(isAllowedOrigin("http://localhost:3000", "localhost:3000", allowed)).toBe(true));

  describe("what is refused", () => {
    it("refuses a stranger's site", () => expect(isAllowedOrigin("https://evil.example", "localhost:3000", allowed)).toBe(false));
    it("refuses a lookalike of an allowed origin", () => {
      expect(isAllowedOrigin("https://addiseats.et.evil.example", "localhost:3000", allowed)).toBe(false);
      expect(isAllowedOrigin("http://addiseats.et", "localhost:3000", allowed)).toBe(false); // the wrong scheme
    });
    it("refuses an Origin that is not a URL", () => expect(isAllowedOrigin("not a url", "localhost:3000", allowed)).toBe(false));
    it("refuses everything not listed when nothing is allowed and no host matches", () => expect(isAllowedOrigin("http://localhost:5173", undefined, [])).toBe(false));
  });
});
EOF

cat > src/realtime/ws-auth.service.spec.ts << 'EOF'
import type { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import type { Socket } from "socket.io";
import { WsAuthService } from "./ws-auth.service.js";

const SECRET = "access-secret-access-secret-access-secret";
const jwt = new JwtService({});
const service = new WsAuthService(jwt, { getOrThrow: () => SECRET } as unknown as ConfigService);
const socketWith = (auth: unknown): Socket => ({ handshake: { auth } }) as unknown as Socket;
const sign = (payload: object, options: object = {}, secret = SECRET) => jwt.signAsync(payload, { secret, expiresIn: 900, ...options });
const claims = { sub: "2", email: "almaz@example.et", roles: ["customer"] };

describe("WsAuthService.fromHandshake", () => {
  it("verifies the Day 61 access token from the handshake payload, and knows when it expires", async () => {
    const user = await service.fromHandshake(socketWith({ token: await sign(claims) }));
    expect(user).toMatchObject({ id: 2, email: "almaz@example.et", roles: ["customer"] });
    expect(user!.expiresAt).toBeGreaterThan(Date.now() + 800_000);
    expect(user!.expiresAt).toBeLessThanOrEqual(Date.now() + 900_000);
  });
  it("carries the restaurantId of a restaurant user", async () => {
    const user = await service.fromHandshake(socketWith({ token: await sign({ ...claims, sub: "5", roles: ["restaurant"], restaurantId: 1 }) }));
    expect(user?.restaurantId).toBe(1);
  });

  describe("what is refused", () => {
    it("refuses no token, an empty token, and a token that is not a string", async () => {
      for (const auth of [undefined, {}, { token: "" }, { token: 12345 }, { token: null }, { token: { a: 1 } }]) {
        expect(await service.fromHandshake(socketWith(auth))).toBeNull();
      }
    });
    it("refuses garbage", async () => expect(await service.fromHandshake(socketWith({ token: "not.a.jwt" }))).toBeNull());
    it("refuses a token signed with another secret (a forgery, or a REFRESH token, which has its own secret)", async () => {
      expect(await service.fromHandshake(socketWith({ token: await sign(claims, {}, "some-other-secret-some-other-secret-1234") }))).toBeNull();
    });
    it("refuses an expired token", async () => {
      expect(await service.fromHandshake(socketWith({ token: await sign(claims, { expiresIn: -60 }) }))).toBeNull();
    });
    it("refuses a token with the wrong algorithm, because the algorithm is pinned", async () => {
      expect(await service.fromHandshake(socketWith({ token: await sign(claims, { algorithm: "HS512" }) }))).toBeNull();
    });
    it('refuses an unsigned token ("alg": "none")', async () => {
      const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
      const unsigned = `${b64({ alg: "none", typ: "JWT" })}.${b64({ ...claims, exp: Math.floor(Date.now() / 1000) + 900 })}.`;
      expect(await service.fromHandshake(socketWith({ token: unsigned }))).toBeNull();
    });
    it("refuses a validly signed token with no usable subject or roles", async () => {
      expect(await service.fromHandshake(socketWith({ token: await sign({ ...claims, sub: "abc" }) }))).toBeNull();
      expect(await service.fromHandshake(socketWith({ token: await sign({ sub: "2", email: "a@example.et" }) }))).toBeNull();
    });
  });
});
EOF

cat > src/realtime/orders.gateway.spec.ts << 'EOF'
import { WsException } from "@nestjs/websockets";
import type { Socket } from "socket.io";
import { OrderPolicy } from "../common/policies/order.policy.js";
import { OrderNotFoundError } from "../orders/order.errors.js";
import type { Order } from "../orders/order.types.js";
import type { OrdersService } from "../orders/orders.service.js";
import { WatchOrderDto } from "./dto/watch-order.dto.js";
import { AUTH_EXPIRED_EVENT, MAX_WATCHED_ORDERS } from "./events.js";
import { OrdersGateway, wsValidationPipe } from "./orders.gateway.js";
import type { SocketUser, WsAuthService } from "./ws-auth.service.js";

// ---- fakes: the gateway is an ordinary class, so no server and no socket.io are needed
const emitted: { rooms: string[]; event: string; payload: unknown }[] = [];
const fakeServer = {
  to(room: string) {
    const chain = { rooms: [room], to(next: string) { chain.rooms.push(next); return chain; }, emit(event: string, payload: unknown) { emitted.push({ rooms: [...chain.rooms], event, payload }); return true; } };
    return chain;
  },
};

const order = (over: Partial<Order> = {}): Order => ({
  id: 1, customer: "Almaz Bekele", customerId: 2, courierId: 4, area: "Bole", status: "PENDING", restaurantId: 1, paymentMethod: "CASH", dishes: [], totalSantim: 100, ...over,
});
const store = new Map<number, Order>();
const orders = { find: (id: number) => { const found = store.get(id); if (!found) throw new OrderNotFoundError(id); return found; } } as unknown as OrdersService;

const future = () => Date.now() + 15 * 60_000;
const user = (over: Partial<SocketUser> = {}): SocketUser => ({ id: 2, email: "almaz@example.et", roles: ["customer"], expiresAt: future(), ...over });

function setup(authResult: SocketUser | null) {
  const auth = { fromHandshake: async () => authResult } as unknown as WsAuthService;
  const gateway = new OrdersGateway(auth, orders, new OrderPolicy());
  (gateway as unknown as { server: unknown }).server = fakeServer;
  return gateway;
}
function client(): Socket & { joined: Set<string> } {
  const joined = new Set<string>();
  return {
    id: "sock-1", data: {}, joined, handshake: { auth: {} },
    join: jest.fn(async (room: string) => void joined.add(room)),
    leave: jest.fn(async (room: string) => void joined.delete(room)),
    disconnect: jest.fn(), emit: jest.fn(),
  } as unknown as Socket & { joined: Set<string> };
}
const errorOf = async (promise: Promise<unknown>): Promise<unknown> => {
  try { await promise; } catch (e) { expect(e).toBeInstanceOf(WsException); return (e as WsException).getError(); }
  throw new Error("expected a WsException");
};

beforeEach(() => {
  emitted.length = 0;
  store.clear();
  store.set(1, order({ id: 1, customerId: 2, courierId: 4 })); // Almaz's, assigned to Kebede
  store.set(2, order({ id: 2, customerId: 3, courierId: undefined })); // Dawit's
});

describe("OrdersGateway: connecting", () => {
  it("disconnects a socket with no valid token, at once, and joins it to nothing", async () => {
    const c = client();
    await setup(null).handleConnection(c);
    expect(c.disconnect).toHaveBeenCalledWith(true); // true: close the transport too
    expect(c.joined.size).toBe(0);
    expect((c.data as { user?: unknown }).user).toBeUndefined();
  });
  it("puts the user on client.data and in their own user room, and nowhere else", async () => {
    const c = client();
    await setup(user()).handleConnection(c);
    expect(c.disconnect).not.toHaveBeenCalled();
    expect((c.data as { user: { id: number } }).user.id).toBe(2);
    expect([...c.joined]).toEqual(["user:2"]);
  });
  it("puts a restaurant user in its restaurant's room too", async () => {
    const c = client();
    await setup(user({ id: 5, roles: ["restaurant"], restaurantId: 1 })).handleConnection(c);
    expect([...c.joined].sort()).toEqual(["restaurant:1", "user:5"]);
  });
  it("does NOT put a customer in a restaurant room, even if their token carries a restaurantId", async () => {
    const c = client();
    await setup(user({ roles: ["customer"], restaurantId: 1 })).handleConnection(c);
    expect([...c.joined]).toEqual(["user:2"]);
  });
  it("never joins an order room on connect (a customer may have two hundred past orders)", async () => {
    const c = client();
    await setup(user({ roles: ["staff"] })).handleConnection(c);
    expect([...c.joined].some((r) => r.startsWith("order:"))).toBe(false);
  });

  describe("a socket never outlives its token", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());
    it("tells the client and closes the socket when the token expires", async () => {
      const c = client();
      await setup(user({ expiresAt: Date.now() + 1000 })).handleConnection(c);
      jest.advanceTimersByTime(999);
      expect(c.disconnect).not.toHaveBeenCalled();
      jest.advanceTimersByTime(2);
      expect(c.emit).toHaveBeenCalledWith(AUTH_EXPIRED_EVENT, expect.objectContaining({ code: "UNAUTHENTICATED" }));
      expect(c.disconnect).toHaveBeenCalledWith(true);
    });
    it("stops the timer when the client disconnects first", async () => {
      const gateway = setup(user({ expiresAt: Date.now() + 1000 }));
      const c = client();
      await gateway.handleConnection(c);
      gateway.handleDisconnect(c);
      jest.advanceTimersByTime(5000);
      expect(c.disconnect).not.toHaveBeenCalled();
    });
  });
});

describe("OrdersGateway: watchOrder (a room name is not a permission)", () => {
  const connected = async (u: SocketUser) => { const gateway = setup(u); const c = client(); await gateway.handleConnection(c); return { gateway, c }; };

  it("lets a customer watch their own order, and acknowledges it", async () => {
    const { gateway, c } = await connected(user());
    expect(await gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 }))).toEqual({ status: "watching", orderId: 1 });
    expect(c.joined.has("order:1")).toBe(true);
  });
  it("lets the assigned courier, and staff, watch it", async () => {
    for (const u of [user({ id: 4, roles: ["courier"] }), user({ id: 1, roles: ["staff"] })]) {
      const { gateway, c } = await connected(u);
      await gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 }));
      expect(c.joined.has("order:1")).toBe(true);
    }
  });

  describe("what is refused", () => {
    it("refuses a stranger's order with NOT_FOUND, and does not join the room", async () => {
      const { gateway, c } = await connected(user({ id: 3 }));
      const error = await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 })));
      expect(error).toEqual({ status: "error", code: "NOT_FOUND", message: "Order not found" });
      expect(c.joined.has("order:1")).toBe(false);
    });
    it("answers a stranger's order and a MISSING order with the IDENTICAL error (existence is a secret)", async () => {
      const { gateway, c } = await connected(user({ id: 3 }));
      const stranger = await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 })));
      const missing = await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 9999 })));
      expect(stranger).toEqual(missing);
    });
    it("refuses the restaurant role (it has no rights over orders yet), and an unassigned courier", async () => {
      for (const u of [user({ id: 5, roles: ["restaurant"], restaurantId: 1 }), user({ id: 7, roles: ["courier"] })]) {
        const { gateway, c } = await connected(u);
        expect(await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 })))).toMatchObject({ code: "NOT_FOUND" });
      }
    });
    it("refuses a message that arrives before the connection was authenticated", async () => {
      const gateway = setup(user());
      const c = client(); // handleConnection never ran
      expect(await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 })))).toMatchObject({ code: "UNAUTHENTICATED" });
    });
    it("refuses a message on a socket whose token has expired, and closes it", async () => {
      const { gateway, c } = await connected(user({ expiresAt: Date.now() - 1 }));
      expect(await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 })))).toMatchObject({ code: "UNAUTHENTICATED" });
      expect(c.disconnect).toHaveBeenCalledWith(true);
    });
    it(`refuses a ${MAX_WATCHED_ORDERS + 1}th watched order, but lets an already-watched one be watched again`, async () => {
      for (let id = 100; id < 100 + MAX_WATCHED_ORDERS + 1; id++) store.set(id, order({ id }));
      const { gateway, c } = await connected(user({ roles: ["staff"] }));
      for (let id = 100; id < 100 + MAX_WATCHED_ORDERS; id++) await gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: id }));
      expect(await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 100 + MAX_WATCHED_ORDERS })))).toMatchObject({ code: "TOO_MANY_WATCHES" });
      await expect(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 100 }))).resolves.toBeDefined();
    });
  });

  it("unwatchOrder leaves the room and frees the slot", async () => {
    const { gateway, c } = await connected(user());
    await gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 }));
    expect(await gateway.unwatchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 }))).toEqual({ status: "unwatched", orderId: 1 });
    expect(c.joined.has("order:1")).toBe(false);
  });
});

describe("OrdersGateway: messages are validated here (the global pipe does not reach a gateway)", () => {
  const pipe = wsValidationPipe();
  const run = (value: unknown) => pipe.transform(value, { type: "body", metatype: WatchOrderDto });
  it("accepts a whole positive number", async () => expect(await run({ orderId: 5 })).toMatchObject({ orderId: 5 }));
  it.each([[{ orderId: "5" }], [{ orderId: 0 }], [{ orderId: -3 }], [{ orderId: 1.5 }], [{}], [{ orderId: 1, admin: true }], [{ orderId: null }]])("refuses %j with INVALID_REQUEST, and never echoes the input", async (value) => {
    const error = await errorOf(Promise.resolve(run(value)));
    expect(error).toEqual({ status: "error", code: "INVALID_REQUEST", message: "Invalid message" });
  });
});

describe("OrdersGateway: events out (the service said what happened; the gateway decides who hears it)", () => {
  it("sends a status change to the watchers, the customer's devices and the courier's devices: and only the minimum", () => {
    setup(user()).onStatusChanged({ order: order({ id: 7, status: "ON_THE_WAY", customerId: 2, courierId: 4 }) });
    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.rooms).toEqual(["order:7", "user:2", "user:4"]);
    expect(emitted[0]!.event).toBe("order.status");
    const payload = emitted[0]!.payload as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(["at", "orderId", "status"]); // an id and a fact, not the order
    expect(payload).toMatchObject({ orderId: 7, status: "ON_THE_WAY" });
    expect(new Date(String(payload["at"])).toISOString()).toBe(payload["at"]);
  });
  it("never names a room for a missing customer or courier", () => {
    setup(user()).onStatusChanged({ order: order({ id: 8, customerId: undefined, courierId: undefined }) });
    expect(emitted[0]!.rooms).toEqual(["order:8"]);
  });
  it("sends a cancellation to the same audience", () => {
    setup(user()).onCancelled({ order: order({ id: 9, customerId: 3, courierId: undefined }) });
    expect(emitted[0]).toMatchObject({ rooms: ["order:9", "user:3"], event: "order.cancelled" });
    expect(Object.keys(emitted[0]!.payload as object).sort()).toEqual(["at", "orderId"]);
  });
  it("never broadcasts to everyone: every emit names at least one room", () => {
    const gateway = setup(user());
    gateway.onStatusChanged({ order: order() });
    gateway.onCancelled({ order: order() });
    expect(emitted.every((e) => e.rooms.length > 0)).toBe(true);
  });
});
EOF

echo "specs written"

# ------------------------------------------------------------------ 8. the matrix: real sockets against a real server (it starts its OWN, on port 3071)
cat > scripts/ws-matrix.mjs << 'EOF'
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
EOF

cat > ws-matrix.sh << 'EOF'
#!/usr/bin/env bash
# The Day 66 WebSocket matrix: real Socket.IO clients against a real server. It builds the app and starts its OWN copy on port 3071
# (a fresh server each run, because the scenarios move seeded orders), so you do not need your dev server for it.
# Usage:  bash ws-matrix.sh
cd "$(dirname "$0")" || exit 1
[ -f .env ] || { echo "No .env here: copy .env.example and fill it in."; exit 1; }
echo "building..."; npx nest build > /dev/null || { echo "build failed"; exit 1; }
set -a; . ./.env; set +a
for var in MAIL_DRIVER MAIL_DELAY_MS MAIL_OUT_DIR NODE_ENV; do unset "$var"; done

OUT=$(mktemp -d); LOG=$(mktemp)
trap 'kill $PID 2>/dev/null; rm -rf "$OUT" "$LOG"' EXIT
env PORT=3071 MAIL_DRIVER=console MAIL_OUT_DIR="$OUT" THROTTLE_STRICT_LIMIT=10000 THROTTLE_REGISTER_LIMIT=10000 node dist/main.js > "$LOG" 2>&1 &
PID=$!
for _ in $(seq 1 40); do curl -s -o /dev/null http://localhost:3071/api/v1/health && break; sleep 0.5; done
curl -s -o /dev/null http://localhost:3071/api/v1/health || { echo "the server did not start:"; tail -5 "$LOG"; exit 1; }

BASE=http://localhost:3071 LOGFILE="$LOG" node scripts/ws-matrix.mjs
EOF
chmod +x ws-matrix.sh

# ------------------------------------------------------------------ 9. the written standard and the README
node - << 'NODE'
const fs = require("fs");
const edit = (f, fn) => { if (!fs.existsSync(f)) { console.log("skipped " + f); return; } const t = fs.readFileSync(f, "utf8"); const r = fn(t); fs.writeFileSync(f, r); console.log(r === t ? "already " + f : "edited  " + f); };

edit("docs/api-standard.md", (t) => t.includes("## 13. Real-time") ? t : t.trimEnd() + `

## 13. Real-time (Day 66)

- **One namespace:** \`/orders\` (Socket.IO). Connect with \`io(url + "/orders", { auth: { token: accessToken } })\`: the token goes in the handshake **auth payload**, never the query string (query strings end up in logs and history). Always \`wss://\` in production.
- **Authentication happens once, at connect.** The Day 61 access token is verified with the same secret and a pinned algorithm; anything wrong (missing, forged, expired, a refresh token) and the server closes the socket at once. **A socket never outlives its token:** when the token expires the server emits \`auth.expired\` and closes it, and the client refreshes the token and reconnects.
- **Origins:** CORS does not stop a WebSocket upgrade, so the gateway checks the Origin header against \`CORS_ORIGINS\` itself (the API's own origin is allowed for the development test page). A client that sends no Origin is not a browser and is allowed: authentication is a token, not a cookie.
- **Rooms** are labels, not permissions, named \`type:id\`: \`user:7\` (every device a person has open, joined on connect), \`restaurant:1\` (a restaurant user's devices, joined on connect), \`order:4821\` (whoever is watching it now, joined only by \`watchOrder\`, **after** \`OrderPolicy.can(user, "read", order)\`). Nothing is ever broadcast to everyone.
- **Client to server:** \`watchOrder { orderId }\` and \`unwatchOrder { orderId }\`, answered with an acknowledgement (\`{ status: "watching" | "unwatched", orderId }\`). A socket may watch at most 20 orders. Messages are validated by the gateway's own pipe (the global one does not reach a gateway); a message of more than 16 KB closes the connection.
- **Server to client:** \`order.status { orderId, status, at }\` and \`order.cancelled { orderId, at }\`, sent to the order's room and to every device of the order's customer and courier. A device in two of those rooms hears it once. Events carry the minimum: an id, a fact and a timestamp (ISO 8601). A client that needs more calls \`GET /orders/:id\`. **Add fields, never rename or remove one:** there is no /v1 to hide behind.
- **Errors** have no status codes, so one shape is sent as an \`exception\` event: \`{ status: "error", code, message }\` with code \`UNAUTHENTICATED\`, \`INVALID_REQUEST\`, \`NOT_FOUND\` or \`TOO_MANY_WATCHES\`. A stranger's order and a missing order give the **identical** \`NOT_FOUND\` (existence is a secret); the truth goes in the log.
- **The REST API is the truth; a socket is a hint that it changed.** After any reconnect a client must re-join what it was watching **and** re-fetch, because rooms live on the server and events may have been missed.
- **The service never knows what a socket is.** \`OrdersService\` emits an in-process application event and the gateway listens. The bus is in memory (gone on restart; not a queue: Day 68).
- **Logs:** ids only (\`connected user=2 socket=...\`), never an address or a token.
`);

edit("README.md", (t) => t.includes("### Real-time (Day 66)") ? t : t.trimEnd() + `

### Real-time (Day 66)
A customer watching an order move from PREPARING to ON_THE_WAY without pressing anything. The server speaks first, over Socket.IO, to exactly the right people.

**Which features need a live channel? (the honest table)**
| Feature | Direction | Honest answer | Built |
|---|---|---|---|
| Customer watches an order's status | server to client | SSE would do | WebSocket, for teaching |
| Courier is told about their order | server to client | SSE would do | WebSocket (the courier's user room) |
| A kitchen tablet gets new orders | server to client | SSE would do | rooms are ready (\`restaurant:N\`); the feed is homework |
| Rider streams live location | client to server | WebSocket | not today (Module 8) |
| Menu changes | server to client | nobody is watching: do not push | nothing (a cache header, Day 56) |
Real-time is a cost (a connection, a room, a reconnection story): spend it where a human is waiting. Two of these would be better served by Server-Sent Events, and we built WebSockets because the syllabus asks for them and the ideas generalise downward.

**Try it:** \`npm run start:dev:relaxed\`, open **http://localhost:3000/live/** (development only), log Almaz into the left pane and Dawit into the right (the password is \`SEED_PASSWORD\`), connect, watch an order in each, then change a status with \`PATCH /api/v1/orders/:id/status\` as staff in Swagger. Neither pane can watch the other's order.

| Piece | Does | File |
|---|---|---|
| \`OrdersGateway\` | Owns the \`/orders\` namespace: connect, \`watchOrder\`, \`unwatchOrder\`, and turns application events into pushes | \`realtime/orders.gateway.ts\` |
| \`WsAuthService\` | Verifies the Day 61 access token from the handshake | \`realtime/ws-auth.service.ts\` |
| \`events.ts\` | The public contract: event names, payloads, room names, error codes | \`realtime/events.ts\` |
| \`order.events.ts\` | The in-process events \`OrdersService\` emits | \`orders/order.events.ts\` |
| \`/live/\` | A static two-pane test client | \`public/live/index.html\` |

**Decisions**
- **The service never knows what a socket is.** \`OrdersService\` emits \`order.status.changed\` / \`order.cancelled\` into an in-process bus and forgets; the gateway listens. Neither imports the other, so there is no circular dependency, and a mailer or an SMS sender can listen to the same event. (The bus is in memory and gone on restart: Day 68's queue is the durable version.)
- **A room name is not a permission.** \`watchOrder\` runs Day 62's \`OrderPolicy\` before joining, and a stranger's order and a missing order give the identical \`NOT_FOUND\`. The policy is a plain function of user, action and order, which is why it works over a socket without changing.
- **Authentication happens once, so the socket must not outlive its token.** The server closes a socket when its access token expires (after sending \`auth.expired\`); the client refreshes and reconnects. Otherwise a demoted user would keep receiving events for the length of the connection.
- **CORS does not stop a WebSocket upgrade**, and the gateway's own \`cors\` option does not inherit \`main.ts\`'s. The gateway checks the Origin against \`CORS_ORIGINS\` itself.
- **The global guards, pipe, filter and interceptors do not run for a socket message** (verified: instrumented, they were called 0 times in Nest 10.4). So the only authentication a socket gets is \`handleConnection\`, the global \`ValidationPipe\` does not validate a message body (the gateway has its own), and an error has no status code (the gateway sends one \`exception\` shape). If you ever put a guard on a handler with \`@UseGuards\`, it must handle a socket context: \`context.switchToHttp().getRequest()\` is not a request there.\n- **Events are named after what happened**, carry the minimum (an id, a status, a timestamp) and are an API: add fields, never rename.
- **Sockets are a hint, not the truth.** The test page re-joins and re-fetches after every reconnect.

**Not built today (and why):** the Redis adapter and sticky sessions (a single instance does not need them; Module 7 adds a second one), \`wss://\` (TLS is Module 7), the restaurant feed and \`events.md\` (homework).

Checks: \`npm test\`, then \`bash ws-matrix.sh\` (real Socket.IO clients against a server it starts itself).
`);
NODE

echo
echo "Done. Next:  npx tsc --noEmit && npm test"
echo "Then:  npm run start:dev:relaxed   and open  http://localhost:3000/live/"
echo "And the matrix (it starts its own server):  bash ws-matrix.sh"

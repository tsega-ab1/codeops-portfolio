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
import { DISH_DOMAIN_EVENTS } from "../dishes/dish.events.js";
import type { DishUpdated } from "../dishes/dish.events.js";
import type { OrderCancelled, OrderStatusChanged } from "../orders/order.events.js";
import type { Order } from "../orders/order.types.js";
import { OrdersService } from "../orders/orders.service.js";
import { WatchOrderDto } from "./dto/watch-order.dto.js";
import { AUTH_EXPIRED_EVENT, CLIENT_MESSAGES, DISH_EVENTS, MAX_WATCHED_ORDERS, ORDER_EVENTS, rooms } from "./events.js";
import type { DishUpdatedEvent, OrderCancelledEvent, OrderStatusEvent, WsErrorCode } from "./events.js";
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
    const order = await this.readable(user, body.orderId);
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

  @OnEvent(DISH_DOMAIN_EVENTS.updated)
  onDishUpdated(event: DishUpdated): void {
    const payload: DishUpdatedEvent = {
      dishId: event.dishId,
      priceSantim: event.priceSantim,
      at: new Date().toISOString(),
    };
    // Restaurant users joined this room after authenticating. Never broadcast a menu change globally.
    this.server.to(rooms.restaurant(event.restaurantId)).emit(DISH_EVENTS.updated, payload);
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
  private async readable(user: AuthenticatedUser, id: number): Promise<Order> {
    let order: Order;
    try {
      order = await this.orders.find(id);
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

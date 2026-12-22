import type { OrderStatus } from "../orders/order.types.js";

// THE SOCKET CONTRACT. It is an API like the HTTP one, but there is no /v1 to hide behind: ADD fields, never rename or remove.
// Events are named after what HAPPENED, not after what a screen should do, so a kitchen tablet and a phone can listen to the same feed.
// Payloads are the minimum (ids and a timestamp): a client that needs more calls GET /orders/:id, which is the truth.

export const DISH_EVENTS = {
  updated: "dish.updated",
} as const;

export interface DishUpdatedEvent {
  dishId: number;
  priceSantim: number;
  at: string;
}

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
export type WsErrorCode = "UNAUTHENTICATED" | "INVALID_REQUEST" | "NOT_FOUND" | "TOO_MANY_WATCHES" | "FORBIDDEN" | "RATE_LIMITED";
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

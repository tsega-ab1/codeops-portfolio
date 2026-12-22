import type { Order, OrderStatus } from "./order.types.js";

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
  from: OrderStatus;
}
export interface OrderCancelled {
  order: Order; // the order as it was, so listeners still know who owned it
}

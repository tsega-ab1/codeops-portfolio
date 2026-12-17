import type { OrderStatus } from "./order.types.js";

/**
 * State-machine rules from Day 71 DESIGN.md.
 *
 * Authorization stays in OrderPolicy/OrderPolicyGuard; this table answers only
 * whether the state transition itself is legal.
 */
export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  PENDING: ["PREPARING", "CANCELLED"],
  PREPARING: ["ON_THE_WAY", "CANCELLED"],
  ON_THE_WAY: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

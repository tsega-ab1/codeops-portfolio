import { ORDER_STATUSES } from "./order.types.js";
import type { OrderStatus } from "./order.types.js";
import { canTransitionOrder, ORDER_TRANSITIONS } from "./order.transitions.js";

const LEGAL_MOVES = new Set([
  "PENDING:PREPARING",
  "PENDING:CANCELLED",
  "PREPARING:ON_THE_WAY",
  "PREPARING:CANCELLED",
  "ON_THE_WAY:DELIVERED",
]);

const CASES = ORDER_STATUSES.flatMap((from) =>
  ORDER_STATUSES.map((to) => ({
    from,
    to,
    expected: LEGAL_MOVES.has(`${from}:${to}`),
  })),
);

describe("order transition table", () => {
  it.each(CASES)("$from -> $to is evaluated from the transition table", ({ from, to, expected }) => {
    expect(canTransitionOrder(from, to)).toBe(expected);
  });

  it("covers all 25 current-status/next-status pairs", () => {
    expect(CASES).toHaveLength(25);
  });

  it("contains the five legal moves defined by the Day 71 state machine", () => {
    const actual = ORDER_STATUSES.flatMap((from) =>
      ORDER_TRANSITIONS[from].map((to) => `${from}:${to}`),
    );
    expect(new Set(actual)).toEqual(LEGAL_MOVES);
    expect(actual).toHaveLength(5);
  });

  it("treats delivered and cancelled as terminal states", () => {
    expect(ORDER_TRANSITIONS.DELIVERED).toEqual([]);
    expect(ORDER_TRANSITIONS.CANCELLED).toEqual([]);
  });
});

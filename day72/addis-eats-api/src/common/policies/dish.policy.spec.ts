import type { AuthenticatedUser } from "../auth/auth.types.js";
import type { Dish } from "../../dishes/dish.types.js";
import { DishPolicy } from "./dish.policy.js";
import type { DishAction } from "./dish.policy.js";

const policy = new DishPolicy();
const dish = (restaurantId: number): Dish => ({ id: 10, restaurantId, name: "Doro Wat", priceSantim: 32000 });
const user = (roles: AuthenticatedUser["roles"], restaurantId?: number): AuthenticatedUser => ({
  id: 9, email: "user@example.et", roles, restaurantId,
});

describe("DishPolicy", () => {
  it("lets staff manage a dish on restaurant 1", () => expect(policy.can(user(["staff"]), "manage", dish(1))).toBe(true));
  it("lets staff manage a dish on another restaurant", () => expect(policy.can(user(["staff"]), "manage", dish(4))).toBe(true));
  it("lets a restaurant user manage a dish on its own menu", () => expect(policy.can(user(["restaurant"], 1), "manage", dish(1))).toBe(true));
  it("refuses a restaurant user managing another restaurant's dish", () => expect(policy.can(user(["restaurant"], 1), "manage", dish(2))).toBe(false));
  it("refuses a restaurant user whose token has no restaurantId", () => expect(policy.can(user(["restaurant"]), "manage", dish(1))).toBe(false));
  it("refuses a customer", () => expect(policy.can(user(["customer"]), "manage", dish(1))).toBe(false));
  it("refuses a customer with a matching restaurantId claim", () => expect(policy.can(user(["customer"], 1), "manage", dish(1))).toBe(false));
  it("refuses a courier", () => expect(policy.can(user(["courier"]), "manage", dish(1))).toBe(false));
  it("refuses a courier with a matching restaurantId claim", () => expect(policy.can(user(["courier"], 1), "manage", dish(1))).toBe(false));
  it("allows combined customer and restaurant roles for the owned menu", () => expect(policy.can(user(["customer", "restaurant"], 1), "manage", dish(1))).toBe(true));
  it("keeps staff access when staff has other roles", () => expect(policy.can(user(["customer", "staff"]), "manage", dish(4))).toBe(true));
  it("fails closed for an unknown runtime action", () => expect(policy.can(user(["restaurant"], 1), "refund" as unknown as DishAction, dish(1))).toBe(false));
});

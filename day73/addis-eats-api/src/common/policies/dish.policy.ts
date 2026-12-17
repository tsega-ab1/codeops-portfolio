import { Injectable } from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import type { Dish } from "../../dishes/dish.types.js";

export const DISH_ACTIONS = ["manage"] as const;
export type DishAction = (typeof DISH_ACTIONS)[number];

@Injectable()
export class DishPolicy {
  can(user: AuthenticatedUser, action: DishAction, dish: Dish): boolean {
    if (action !== "manage") return false;
    if (user.roles.includes("staff")) return true;
    return user.roles.includes("restaurant") &&
      user.restaurantId !== undefined &&
      user.restaurantId === dish.restaurantId;
  }
}

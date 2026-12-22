import { ExecutionContext, createParamDecorator } from "@nestjs/common";
import type { Dish } from "../../dishes/dish.types.js";

// The guard loads and authorizes the resource once; the controller reuses that record.
export const CurrentDish = createParamDecorator((_data: unknown, context: ExecutionContext): Dish => {
  const dish = context.switchToHttp().getRequest<{ dish?: Dish }>().dish;
  if (!dish) throw new Error("@CurrentDish() needs DishManageGuard on the same route");
  return dish;
});

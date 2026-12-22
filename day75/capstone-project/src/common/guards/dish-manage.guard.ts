import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import type { AuthRequest } from "../auth/auth.types.js";
import { DishPolicy } from "../policies/dish.policy.js";
import { DishesService } from "../../dishes/dishes.service.js";
import type { Dish } from "../../dishes/dish.types.js";

// The same decision for a dish: it belongs to a restaurant, and only that restaurant's users (or staff) may manage it.
type DishRequest = AuthRequest & { params: Record<string, string>; dish?: Dish };

@Injectable()
export class DishManageGuard implements CanActivate {
  constructor(
    @InjectPinoLogger(DishManageGuard.name) private readonly logger: PinoLogger,
    private readonly dishes: DishesService,
    private readonly policy: DishPolicy,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<DishRequest>();
    const user = req.user;
    if (!user) return false;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new BadRequestException("Validation failed (numeric string is expected)");

    const dish = this.dishes.findOne(id); // 404 if the dish does not exist
    if (!this.policy.can(user, "manage", dish)) {
      this.logger.warn({ userId: user.id, dishId: id, restaurantId: dish.restaurantId }, "access refused: not this user's menu");
      throw new ForbiddenException("You may only manage dishes on your own restaurant's menu");
    }
    req.dish = dish; // pass the already-authorized record to the controller
    return true;
  }
}

import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import type { AuthRequest } from "../auth/auth.types.js";
import { POLICY_KEY } from "../decorators/check-policy.decorator.js";
import { OrderNotFoundError } from "../../orders/order.errors.js";
import type { Order } from "../../orders/order.types.js";
import { OrdersService } from "../../orders/orders.service.js";
import { OrderPolicy } from "../policies/order.policy.js";
import type { OrderAction } from "../policies/order.policy.js";

type OrderRequest = AuthRequest & { params: Record<string, string>; order?: Order };
const VERB: Record<OrderAction, string> = {
  read: "read",
  cancel: "cancel",
  updateStatus: "change the status of",
};

@Injectable()
export class OrderPolicyGuard implements CanActivate {
  constructor(
    @InjectPinoLogger(OrderPolicyGuard.name) private readonly logger: PinoLogger,
    private readonly reflector: Reflector,
    private readonly orders: OrdersService,
    private readonly policy: OrderPolicy,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const action = this.reflector.get<OrderAction | undefined>(POLICY_KEY, context.getHandler());
    if (!action) return true;

    const req = context.switchToHttp().getRequest<OrderRequest>();
    const user = req.user;
    if (!user) return false;

    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new BadRequestException("Validation failed (numeric string is expected)");

    let order: Order;
    try {
      order = await this.orders.find(id);
    } catch (error) {
      if (error instanceof OrderNotFoundError && action === "cancel" && user.roles.includes("staff")) return true;
      throw error;
    }

    if (!this.policy.can(user, "read", order)) {
      this.logger.warn({ userId: user.id, orderId: id, action, answered: 404 }, "access refused: order hidden from caller");
      throw new OrderNotFoundError(id);
    }
    if (!this.policy.can(user, action, order)) {
      this.logger.warn({ userId: user.id, orderId: id, action, answered: 403 }, "access refused: action not allowed");
      throw new ForbiddenException(`You are not allowed to ${VERB[action]} order ${id}`);
    }

    req.order = order;
    return true;
  }
}

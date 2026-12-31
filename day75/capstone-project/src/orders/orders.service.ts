import { Inject, Injectable } from "@nestjs/common";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import type { AuthenticatedUser } from "../common/auth/auth.types.js";
import { OrderPolicy } from "../common/policies/order.policy.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { pickFields } from "../common/page.js";
import type { Page } from "../common/page.js";
import { DishNotOnMenuError } from "../dishes/dish.errors.js";
import { DishesService } from "../dishes/dishes.service.js";
import { RestaurantClosedError } from "../restaurants/restaurant.errors.js";
import { RestaurantsService } from "../restaurants/restaurants.service.js";
import type { CreateOrderDto } from "./dto/create-order.dto.js";
import type { FindOrdersQuery } from "./dto/find-orders.query.js";
import { InvalidTransitionError, OrderNotFoundError } from "./order.errors.js";
import { ORDER_DOMAIN_EVENTS } from "./order.events.js";
import type { OrderCancelled, OrderStatusChanged } from "./order.events.js";
import { ORDER_REPOSITORY } from "./order.repository.js";
import type { NewOrder, OrderListCriteria, OrderRepository } from "./order.repository.js";
import type { Area, Order, OrderStatus } from "./order.types.js";
import { canTransitionOrder } from "./order.transitions.js";

@Injectable()
export class OrdersService {
  constructor(
    @InjectPinoLogger(OrdersService.name) private readonly logger: PinoLogger,
    @Inject(ORDER_REPOSITORY) private readonly repository: OrderRepository,
    private readonly restaurants: RestaurantsService,
    private readonly dishes: DishesService,
    private readonly policy: OrderPolicy,
    private readonly notifications: NotificationsService,
    private readonly events: EventEmitter2,
  ) {}

  async findAll(query: FindOrdersQuery, user: AuthenticatedUser): Promise<Page<Partial<Order>>> {
    const rows = await this.repository.list(this.listCriteria(query, user));
    return this.project(rows, query);
  }

  async findByRestaurant(
    restaurantId: number,
    query: FindOrdersQuery,
    user: AuthenticatedUser,
  ): Promise<Page<Partial<Order>>> {
    // Check the parent first: an unknown restaurant is a 404, not an empty page.
    this.restaurants.findOne(restaurantId);
    const rows = await this.repository.list(this.listCriteria(query, user, restaurantId));
    return this.project(rows, query);
  }

  async find(id: number): Promise<Order> {
    const order = await this.repository.byId(id);
    if (order === undefined) throw new OrderNotFoundError(id);
    return order;
  }

  async create(dto: CreateOrderDto, user: AuthenticatedUser, requestId?: string): Promise<Order> {
    // Guard clauses remain in the same order as Module 4: existence, state, menu membership, then write.
    const restaurant = this.restaurants.findOne(dto.restaurantId);
    if (!restaurant.isOpen) throw new RestaurantClosedError(restaurant.id);

    const wanted = [...new Set(dto.lines.map((line) => line.dishId))];
    const menu = this.dishes.findByIds(wanted);
    const offMenu = wanted.filter(
      (id) => !menu.some((dish) => dish.id === id && dish.restaurantId === restaurant.id),
    );
    if (offMenu.length > 0) throw new DishNotOnMenuError(restaurant.id, offMenu);

    const items: NewOrder["dishes"] = dto.lines.flatMap((line) => {
      const dish = menu.find((candidate) => candidate.id === line.dishId);
      if (!dish) return [];
      return Array.from({ length: line.quantity }, () => ({
        dishId: dish.id,
        name: dish.name,
        priceSantim: dish.priceSantim,
      }));
    });
    const totalSantim = items.reduce((sum, item) => sum + item.priceSantim, 0);

    const saved = await this.repository.create({
      customer: dto.customer,
      customerId: user.id,
      area: dto.area,
      status: "PENDING",
      restaurantId: restaurant.id,
      paymentMethod: dto.paymentMethod,
      dishes: items,
      telebirrPhone: dto.phone,
      totalSantim,
    });

    this.logger.info({
      orderId: saved.id,
      restaurantId: saved.restaurantId,
      area: saved.area,
      paymentMethod: saved.paymentMethod,
      totalSantim: saved.totalSantim,
    }, "order created");
    // Queueing is deliberately after commit; email/AI/network work is never inside the DB transaction.
    this.notifications.orderPlaced(saved, requestId);
    return saved;
  }

  async updateStatus(id: number, next: OrderStatus): Promise<Order> {
    const order = await this.find(id);
    if (!canTransitionOrder(order.status, next)) {
      throw new InvalidTransitionError(order.status, next);
    }
    const updated = await this.repository.save({ ...order, status: next });
    this.logger.info({ orderId: id, from: order.status, to: next }, "order status changed");
    this.events.emit(ORDER_DOMAIN_EVENTS.statusChanged, { order: updated, from: order.status } satisfies OrderStatusChanged);
    return updated;
  }

  async cancel(id: number): Promise<void> {
    const existing = await this.repository.byId(id);
    await this.repository.delete(id);
    if (existing) this.events.emit(ORDER_DOMAIN_EVENTS.cancelled, { order: existing } satisfies OrderCancelled);
  }

  feesByArea(): Record<Area, number> {
    return {
      Bole: 4000,
      Kazanchis: 6000,
      Piassa: 6000,
      Megenagna: 6000,
    };
  }

  async summarise<K extends keyof Order>(key: K): Promise<Order[K][]> {
    return (await this.repository.all()).map((order) => order[key]);
  }

  private listCriteria(
    query: FindOrdersQuery,
    user: AuthenticatedUser,
    restaurantId?: number,
  ): OrderListCriteria {
    return {
      visibility: this.policy.readScope(user),
      ...(restaurantId !== undefined ? { restaurantId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.area ? { area: query.area } : {}),
      sort: query.sort,
      limit: query.limit,
      offset: query.offset,
    };
  }

  private project(page: Page<Order>, query: FindOrdersQuery): Page<Partial<Order>> {
    if (!query.fields) return page;
    return { ...page, items: page.items.map((order) => pickFields(order, query.fields!)) };
  }
}

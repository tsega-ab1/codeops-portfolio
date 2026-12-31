import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service.js";
import { paginate, sortRows } from "../common/page.js";
import type { Page } from "../common/page.js";
import type { OrderVisibility } from "../common/policies/order.policy.js";
import { SEED_ORDERS } from "./orders.seed.js";
import type { Area, Dish, Order, OrderStatus, PaymentMethod } from "./order.types.js";

// An interface is erased at build time, so the container needs a token.
export const ORDER_REPOSITORY = "ORDER_REPOSITORY";
export type NewOrder = Omit<Order, "id" | "dishes"> & { dishes: Array<Dish & { dishId: number }> };

export interface OrderListCriteria {
  visibility: OrderVisibility;
  restaurantId?: number;
  status?: OrderStatus[];
  area?: Area[];
  sort: string;
  limit: number;
  offset: number;
}

export interface OrderRepository {
  byId(id: number): Promise<Order | undefined>;
  all(): Promise<Order[]>;
  list(criteria: OrderListCriteria): Promise<Page<Order>>;
  create(order: NewOrder): Promise<Order>;
  save(order: Order): Promise<Order>;
  delete(id: number): Promise<boolean>;
}

function toSafeNumber(value: bigint, field: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error(`${field} exceeds JavaScript's safe integer range`);
  return number;
}

function toBigInt(value: number, field: string): bigint {
  if (!Number.isSafeInteger(value)) throw new Error(`${field} is outside JavaScript's safe integer range`);
  return BigInt(value);
}

function normalizeTeleBirrPhone(phone: string | undefined): string | null {
  if (!phone) return null;
  return phone.startsWith("09") ? `+251${phone.slice(1)}` : phone;
}

type PrismaOrderWithItems = Prisma.OrderGetPayload<{ include: { items: true } }>;

function toDomain(row: PrismaOrderWithItems): Order {
  return {
    id: toSafeNumber(row.id, "orders.id"),
    customer: row.customerNameSnapshot,
    customerId: toSafeNumber(row.customerUserId, "orders.customer_user_id"),
    ...(row.courierUserId !== null ? { courierId: toSafeNumber(row.courierUserId, "orders.courier_user_id") } : {}),
    area: row.area as Area,
    status: row.status as OrderStatus,
    restaurantId: toSafeNumber(row.restaurantId, "orders.restaurant_id"),
    paymentMethod: row.paymentMethod as PaymentMethod,
    dishes: row.items.flatMap((item) => Array.from({ length: item.quantity }, () => ({
      name: item.dishNameSnapshot,
      priceSantim: toSafeNumber(item.unitSantimSnapshot, "order_items.unit_santim_snapshot"),
    }))),
    ...(row.telebirrPhone ? { telebirrPhone: row.telebirrPhone } : {}),
    totalSantim: toSafeNumber(row.totalSantim, "orders.total_santim"),
  };
}

function toOrderBy(raw: string): Prisma.OrderOrderByWithRelationInput[] {
  const clauses = raw.split(",").map<Prisma.OrderOrderByWithRelationInput>((part) => {
    const descending = part.startsWith("-");
    const field = descending ? part.slice(1) : part;
    const direction: Prisma.SortOrder = descending ? "desc" : "asc";
    switch (field) {
      case "id": return { id: direction };
      case "customer": return { customerNameSnapshot: direction };
      case "area": return { area: direction };
      case "totalSantim": return { totalSantim: direction };
      default: throw new Error(`Unsupported order sort field: ${field}`);
    }
  });
  // Stable ordering makes adjacent pages deterministic when the chosen sort key ties.
  if (!raw.split(",").some((part) => part.replace(/^-/, "") === "id")) {
    clauses.push({ id: "asc" });
  }
  return clauses;
}

function toWhere(criteria: OrderListCriteria): Prisma.OrderWhereInput {
  return {
    ...(criteria.visibility.kind === "user"
      ? {
          OR: [
            { customerUserId: toBigInt(criteria.visibility.userId, "orders visibility user id") },
            { courierUserId: toBigInt(criteria.visibility.userId, "orders visibility user id") },
          ],
        }
      : {}),
    ...(criteria.restaurantId !== undefined ? { restaurantId: toBigInt(criteria.restaurantId, "orders restaurant id") } : {}),
    ...(criteria.status?.length ? { status: { in: criteria.status } } : {}),
    ...(criteria.area?.length ? { area: { in: criteria.area } } : {}),
  };
}

@Injectable()
export class PrismaOrderRepository implements OrderRepository {
  constructor(private readonly prisma: PrismaService) {}

  async byId(id: number): Promise<Order | undefined> {
    if (!Number.isSafeInteger(id) || id < 1) return undefined;
    const row = await this.prisma.order.findUnique({
      where: { id: toBigInt(id, "orders.id") },
      include: { items: true },
    });
    return row ? toDomain(row) : undefined;
  }

  async all(): Promise<Order[]> {
    const rows = await this.prisma.order.findMany({ include: { items: true } });
    return rows.map(toDomain);
  }

  async list(criteria: OrderListCriteria): Promise<Page<Order>> {
    const where = toWhere(criteria);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({
        where,
        include: { items: true },
        orderBy: toOrderBy(criteria.sort),
        skip: criteria.offset,
        take: criteria.limit,
      }),
      this.prisma.order.count({ where }),
    ]);
    return { items: items.map(toDomain), total, limit: criteria.limit, offset: criteria.offset };
  }

  async create(order: NewOrder): Promise<Order> {
    if (!order.customerId) throw new Error("An order must have an authenticated customer user id.");
    const grouped = new Map<number, { quantity: number; name: string; priceSantim: number }>();
    for (const item of order.dishes) {
      if (!Number.isSafeInteger(item.dishId) || item.dishId < 1) throw new Error("Every persisted order line must include a safe positive dish id.");
      const current = grouped.get(item.dishId);
      if (current) current.quantity += 1;
      else grouped.set(item.dishId, { quantity: 1, name: item.name, priceSantim: item.priceSantim });
    }

    // Parent and all order lines are one database transaction. The tx client is used for
    // every write in this callback; a failed FK/check/line insert rolls the parent back too.
    const saved = await this.prisma.$transaction(async (tx) => tx.order.create({
      data: {
        customerUserId: toBigInt(order.customerId!, "orders.customer_user_id"),
        restaurantId: toBigInt(order.restaurantId, "orders.restaurant_id"),
        customerNameSnapshot: order.customer,
        area: order.area,
        status: order.status,
        paymentMethod: order.paymentMethod,
        telebirrPhone: normalizeTeleBirrPhone(order.telebirrPhone),
        deliveryFeeSantim: 0n,
        totalSantim: toBigInt(order.totalSantim, "orders.total_santim"),
        items: {
          create: [...grouped.entries()].map(([dishId, item]) => ({
            dish: { connect: { id: toBigInt(dishId, "order_items.dish_id") } },
            quantity: item.quantity,
            dishNameSnapshot: item.name,
            unitSantimSnapshot: toBigInt(item.priceSantim, "order_items.unit_santim_snapshot"),
          })),
        },
      },
      include: { items: true },
    }));
    return toDomain(saved);
  }

  async save(order: Order): Promise<Order> {
    const row = await this.prisma.order.update({
      where: { id: toBigInt(order.id, "orders.id") },
      data: {
        status: order.status,
        courierUserId: order.courierId === undefined ? null : toBigInt(order.courierId, "orders.courier_user_id"),
      },
      include: { items: true },
    });
    return toDomain(row);
  }

  async delete(id: number): Promise<boolean> {
    if (!Number.isSafeInteger(id) || id < 1) return false;
    const result = await this.prisma.order.deleteMany({ where: { id: toBigInt(id, "orders.id") } });
    return result.count > 0;
  }
}

// Kept for isolated unit tests. Production binds PrismaOrderRepository in OrdersModule.
@Injectable()
export class InMemoryOrderRepository implements OrderRepository {
  private readonly orders = new Map<number, Order>(
    SEED_ORDERS.map((order): [number, Order] => [order.id, order]),
  );

  async byId(id: number): Promise<Order | undefined> {
    return this.orders.get(id);
  }

  async all(): Promise<Order[]> {
    return [...this.orders.values()];
  }

  async list(criteria: OrderListCriteria): Promise<Page<Order>> {
    let rows = await this.all();
    if (criteria.visibility.kind === "user") {
      rows = rows.filter((order) =>
        order.customerId === criteria.visibility.userId || order.courierId === criteria.visibility.userId);
    }
    if (criteria.restaurantId !== undefined) {
      rows = rows.filter((order) => order.restaurantId === criteria.restaurantId);
    }
    if (criteria.status?.length) rows = rows.filter((order) => criteria.status!.includes(order.status));
    if (criteria.area?.length) rows = rows.filter((order) => criteria.area!.includes(order.area));
    return paginate(sortRows(rows, criteria.sort), criteria);
  }

  async create(order: NewOrder): Promise<Order> {
    const id = Math.max(0, ...this.orders.keys()) + 1;
    const { dishes, ...fields } = order;
    const saved: Order = { ...fields, id, dishes: dishes.map(({ name, priceSantim }) => ({ name, priceSantim })) };
    this.orders.set(id, saved);
    return saved;
  }

  async save(order: Order): Promise<Order> {
    this.orders.set(order.id, order);
    return order;
  }

  async delete(id: number): Promise<boolean> {
    return this.orders.delete(id);
  }
}

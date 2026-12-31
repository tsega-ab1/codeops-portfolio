import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { SEED_ORDERS } from "./orders.seed.js";
import type { Order } from "./order.types.js";
import type { Area, OrderStatus, PaymentMethod } from "./order.types.js";

// An interface is erased at build time, so the container needs a token.
export const ORDER_REPOSITORY = "ORDER_REPOSITORY";
export type NewOrder = Omit<Order, "id">;

export interface OrderRepository {
  byId(id: number): Promise<Order | undefined>;
  all(): Promise<Order[]>;
  create(order: NewOrder): Promise<Order>;
  save(order: Order): Promise<Order>;
  delete(id: number): Promise<boolean>;
}

function toSafeNumber(value: bigint, field: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error(`${field} exceeds JavaScript's safe integer range`);
  return number;
}

function normalizeTeleBirrPhone(phone: string | undefined): string | null {
  if (!phone) return null;
  return phone.startsWith("09") ? `+251${phone.slice(1)}` : phone;
}

type PrismaOrderWithItems = Awaited<ReturnType<PrismaService["order"]["findUnique"]>> & {
  items?: Array<{
    dishId: bigint;
    quantity: number;
    dishNameSnapshot: string;
    unitSantimSnapshot: bigint;
  }>;
};

function toDomain(row: NonNullable<PrismaOrderWithItems>): Order {
  const items = row.items ?? [];
  return {
    id: toSafeNumber(row.id, "orders.id"),
    customer: row.customerNameSnapshot,
    customerId: toSafeNumber(row.customerUserId, "orders.customer_user_id"),
    ...(row.courierUserId !== null ? { courierId: toSafeNumber(row.courierUserId, "orders.courier_user_id") } : {}),
    area: row.area as Area,
    status: row.status as OrderStatus,
    restaurantId: toSafeNumber(row.restaurantId, "orders.restaurant_id"),
    paymentMethod: row.paymentMethod as PaymentMethod,
    dishes: items.flatMap((item) => Array.from({ length: item.quantity }, () => ({
      dishId: toSafeNumber(item.dishId, "order_items.dish_id"),
      name: item.dishNameSnapshot,
      priceSantim: toSafeNumber(item.unitSantimSnapshot, "order_items.unit_santim_snapshot"),
    }))),
    ...(row.telebirrPhone ? { telebirrPhone: row.telebirrPhone } : {}),
    totalSantim: toSafeNumber(row.totalSantim, "orders.total_santim"),
  };
}

@Injectable()
export class PrismaOrderRepository implements OrderRepository {
  constructor(private readonly prisma: PrismaService) {}

  async byId(id: number): Promise<Order | undefined> {
    if (!Number.isSafeInteger(id) || id < 1) return undefined;
    const row = await this.prisma.order.findUnique({
      where: { id: BigInt(id) },
      include: { items: true },
    });
    return row ? toDomain(row) : undefined;
  }

  async all(): Promise<Order[]> {
    const rows = await this.prisma.order.findMany({ include: { items: true } });
    return rows.map((row) => toDomain(row));
  }

  async create(order: NewOrder): Promise<Order> {
    if (!order.customerId) throw new Error("An order must have an authenticated customer user id.");
    const grouped = new Map<number, { quantity: number; name: string; priceSantim: number }>();
    for (const item of order.dishes) {
      if (!item.dishId) throw new Error("Every persisted order line must include its dish id.");
      const current = grouped.get(item.dishId);
      if (current) current.quantity += 1;
      else grouped.set(item.dishId, { quantity: 1, name: item.name, priceSantim: item.priceSantim });
    }

    // Parent and all order lines are one database transaction. The tx client is used for
    // every write in this callback; a failed FK/check/line insert rolls the parent back too.
    const saved = await this.prisma.$transaction(async (tx) => tx.order.create({
      data: {
        customerUserId: BigInt(order.customerId!),
        restaurantId: BigInt(order.restaurantId),
        customerNameSnapshot: order.customer,
        area: order.area,
        status: order.status,
        paymentMethod: order.paymentMethod,
        telebirrPhone: normalizeTeleBirrPhone(order.telebirrPhone),
        deliveryFeeSantim: 0n,
        totalSantim: BigInt(order.totalSantim),
        items: {
          create: [...grouped.entries()].map(([dishId, item]) => ({
            dish: { connect: { id: BigInt(dishId) } },
            quantity: item.quantity,
            dishNameSnapshot: item.name,
            unitSantimSnapshot: BigInt(item.priceSantim),
          })),
        },
      },
      include: { items: true },
    }));
    return toDomain(saved);
  }

  async save(order: Order): Promise<Order> {
    const row = await this.prisma.order.update({
      where: { id: BigInt(order.id) },
      data: {
        status: order.status,
        courierUserId: order.courierId === undefined ? null : BigInt(order.courierId),
      },
      include: { items: true },
    });
    return toDomain(row);
  }

  async delete(id: number): Promise<boolean> {
    if (!Number.isSafeInteger(id) || id < 1) return false;
    const result = await this.prisma.order.deleteMany({ where: { id: BigInt(id) } });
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

  async create(order: NewOrder): Promise<Order> {
    const id = Math.max(0, ...this.orders.keys()) + 1;
    const saved: Order = { ...order, id };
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

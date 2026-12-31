import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service.js";
import { PrismaOrderRepository } from "./order.repository.js";
import type { NewOrder } from "./order.repository.js";

const postgresDescribe = process.env.RUN_PG_INTEGRATION === "1" ? describe : describe.skip;

postgresDescribe("PrismaOrderRepository · real PostgreSQL", () => {
  let prisma: PrismaService | undefined;
  let reader: PrismaService | undefined;
  let repository: PrismaOrderRepository | undefined;
  let testDatabaseUrl: string;

  const config = (databaseUrl: string): ConfigService => ({
    getOrThrow: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined,
    get: (key: string) => process.env[key],
  } as unknown as ConfigService);

  beforeAll(async () => {
    testDatabaseUrl = process.env.DATABASE_TEST_URL ?? "";
    if (!testDatabaseUrl) {
      throw new Error("Set DATABASE_TEST_URL to a disposable database such as addis_eats_test.");
    }
    const databaseName = new URL(testDatabaseUrl).pathname.replace(/^\//, "").toLowerCase();
    if (!databaseName.includes("test")) {
      throw new Error("Safety stop: DATABASE_TEST_URL database name must include 'test'.");
    }

    const primary = new PrismaService(config(testDatabaseUrl));
    const replica = new PrismaService(config(testDatabaseUrl));
    prisma = primary;
    reader = replica;
    await primary.$connect();
    await replica.$connect();
    repository = new PrismaOrderRepository(primary);
  });

  afterAll(async () => {
    await reader?.$disconnect();
    await prisma?.$disconnect();
  });

  async function fixtures(): Promise<{ userId: number; restaurantId: number; dishId: number; price: number; area: string }> {
    const db = prisma;
    if (!db) throw new Error('PostgreSQL test client was not initialized.');
    const user = await db.user.findFirst({ orderBy: { id: "asc" }, select: { id: true } });
    const restaurant = await db.restaurant.findFirst({
      where: { isOpen: true },
      orderBy: { id: "asc" },
      select: { id: true, area: true },
    });
    if (!user || !restaurant) {
      throw new Error("The disposable test DB needs the Day 78 users/restaurants seed.");
    }
    const dish = await db.dish.findFirst({
      where: { restaurantId: restaurant.id },
      orderBy: { id: "asc" },
      select: { id: true, priceSantim: true },
    });
    if (!dish) throw new Error("The selected test restaurant needs at least one menu item.");
    const userId = Number(user.id);
    const restaurantId = Number(restaurant.id);
    const dishId = Number(dish.id);
    const price = Number(dish.priceSantim);
    if (![userId, restaurantId, dishId, price].every(Number.isSafeInteger)) {
      throw new Error("The selected database fixture ID or price exceeds the JS safe-integer range.");
    }
    return { userId, restaurantId, dishId, price, area: restaurant.area };
  }

  function order(marker: string, fixture: Awaited<ReturnType<typeof fixtures>>, dishId: number): NewOrder {
    return {
      customer: marker,
      customerId: fixture.userId,
      area: fixture.area as NewOrder["area"],
      status: "PENDING",
      restaurantId: fixture.restaurantId,
      paymentMethod: "CASH",
      dishes: [{ dishId, name: "Rollback test item", priceSantim: fixture.price }],
      totalSantim: fixture.price,
    };
  }

  it("rolls back the order row when an order line violates a PostgreSQL CHECK constraint", async () => {
    const fixture = await fixtures();
    const marker = `day80-rollback-${Date.now()}`;
    const invalidLineOrder = order(marker, fixture, fixture.dishId);
    const validLine = invalidLineOrder.dishes[0];
    if (!validLine) throw new Error("The test fixture did not produce an order line.");
    // Twenty-one units violate the real order_items_quantity_valid CHECK after the
    // parent order insert has begun. The interactive transaction must roll it all back.
    invalidLineOrder.dishes = Array.from({ length: 21 }, () => ({ ...validLine }));
    invalidLineOrder.totalSantim = fixture.price * 21;
    const db = prisma;
    const readDb = reader;
    const repo = repository;
    if (!db || !readDb || !repo) throw new Error('PostgreSQL test clients were not initialized.');
    const before = await db.order.count({ where: { customerNameSnapshot: marker } });

    await expect(repo.create(invalidLineOrder)).rejects.toMatchObject({ code: "P2004" });

    // Query through a second pooled client: no parent row may have survived the failed nested write.
    const after = await readDb.order.count({ where: { customerNameSnapshot: marker } });
    expect(after).toBe(before);
  });

  it("commits the order and line atomically and reads them through a fresh client", async () => {
    const fixture = await fixtures();
    const marker = `day80-persist-${Date.now()}`;
    const db = prisma;
    const readDb = reader;
    const repo = repository;
    if (!db || !readDb || !repo) throw new Error('PostgreSQL test clients were not initialized.');
    let createdId: number | undefined;

    try {
      const saved = await repo.create(order(marker, fixture, fixture.dishId));
      createdId = saved.id;
      expect(saved.id).toBeGreaterThan(0);

      const found = await readDb.order.findUnique({
        where: { id: BigInt(saved.id) },
        include: { items: true },
      });
      expect(found).not.toBeNull();
      expect(found?.customerNameSnapshot).toBe(marker);
      expect(found?.items).toHaveLength(1);
      expect(found?.items[0]?.quantity).toBe(1);
    } finally {
      if (createdId !== undefined) {
        await db.order.deleteMany({ where: { id: BigInt(createdId) } });
      }
    }
  });
});

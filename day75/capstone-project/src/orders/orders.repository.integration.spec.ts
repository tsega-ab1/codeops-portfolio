import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service.js";
import { PrismaOrderRepository } from "./order.repository.js";
import type { NewOrder } from "./order.repository.js";

const postgresDescribe = process.env.RUN_PG_INTEGRATION === "1" ? describe : describe.skip;

postgresDescribe("PrismaOrderRepository · real PostgreSQL", () => {
  let prisma: PrismaService;
  let reader: PrismaService;
  let repository: PrismaOrderRepository;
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

    prisma = new PrismaService(config(testDatabaseUrl));
    reader = new PrismaService(config(testDatabaseUrl));
    await prisma.$connect();
    await reader.$connect();
    repository = new PrismaOrderRepository(prisma);
  });

  afterAll(async () => {
    if (reader) await reader.$disconnect();
    if (prisma) await prisma.$disconnect();
  });

  async function fixtures(): Promise<{ userId: number; restaurantId: number; dishId: number; price: number; area: string }> {
    const user = await prisma.user.findFirst({ orderBy: { id: "asc" }, select: { id: true } });
    const restaurant = await prisma.restaurant.findFirst({
      where: { isOpen: true },
      orderBy: { id: "asc" },
      select: { id: true, area: true },
    });
    if (!user || !restaurant) {
      throw new Error("The disposable test DB needs the Day 78 users/restaurants seed.");
    }
    const dish = await prisma.dish.findFirst({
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

  it("rolls back the order row when an order line cannot connect to a dish", async () => {
    const fixture = await fixtures();
    const marker = `day80-rollback-${Date.now()}`;
    const missingDishId = Number.MAX_SAFE_INTEGER;
    const before = await prisma.order.count({ where: { customerNameSnapshot: marker } });

    await expect(repository.create(order(marker, fixture, missingDishId))).rejects.toBeDefined();

    // Query through a second pooled client: no parent row may have survived the failed nested write.
    const after = await reader.order.count({ where: { customerNameSnapshot: marker } });
    expect(after).toBe(before);
  });

  it("commits the order and line atomically and reads them through a fresh client", async () => {
    const fixture = await fixtures();
    const marker = `day80-persist-${Date.now()}`;
    let createdId: number | undefined;

    try {
      const saved = await repository.create(order(marker, fixture, fixture.dishId));
      createdId = saved.id;
      expect(saved.id).toBeGreaterThan(0);

      const found = await reader.order.findUnique({
        where: { id: BigInt(saved.id) },
        include: { items: true },
      });
      expect(found).not.toBeNull();
      expect(found?.customerNameSnapshot).toBe(marker);
      expect(found?.items).toHaveLength(1);
      expect(found?.items[0]?.quantity).toBe(1);
    } finally {
      if (createdId !== undefined) {
        await prisma.order.deleteMany({ where: { id: BigInt(createdId) } });
      }
    }
  });
});

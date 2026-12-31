import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "@prisma/client";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(config: ConfigService) {
    const connectionString = config.getOrThrow<string>("DATABASE_URL");
    const poolMax = Number(config.get<string>("DATABASE_POOL_MAX") ?? 10);
    const url = new URL(connectionString);
    // Prisma 6 owns the pool. Keep the per-process limit explicit so several API
    // instances cannot silently consume PostgreSQL's entire connection budget.
    url.searchParams.set("connection_limit", String(poolMax));
    url.searchParams.set("pool_timeout", config.get<string>("DATABASE_POOL_TIMEOUT") ?? "10");
    url.searchParams.set("connect_timeout", config.get<string>("DATABASE_CONNECT_TIMEOUT") ?? "5");
    const log = config.get<string>("NODE_ENV") === "development"
      ? ["query", "warn", "error"] as const
      : ["warn", "error"] as const;
    super({ datasources: { db: { url: url.toString() } }, log: [...log] });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    await this.$queryRawUnsafe("SELECT 1");
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async databaseReady(): Promise<boolean> {
    await this.$queryRawUnsafe("SELECT 1");
    return true;
  }
}

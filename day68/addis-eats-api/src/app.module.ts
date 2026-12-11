import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { LoggerModule } from "nestjs-pino";
import { AuthModule } from "./auth/auth.module.js";
import { JwtAuthGuard } from "./auth/guards/jwt-auth.guard.js";
import { RolesGuard } from "./common/guards/roles.guard.js";
import { LoggingInterceptor } from "./common/interceptors/logging.interceptor.js";
import { TimeoutInterceptor } from "./common/interceptors/timeout.interceptor.js";
import { RequestIdMiddleware } from "./common/middleware/request-id.middleware.js";
import { loggerConfig } from "./config/logger.config.js";
import { validateEnv } from "./config/validate-env.js";
import { UsersModule } from "./users/users.module.js";
import { StorageModule } from "./common/storage/storage.module.js";
import { EventEmitterModule } from "@nestjs/event-emitter";
import { RealtimeModule } from "./realtime/realtime.module.js";
import { AiModule } from "./common/ai/ai.module.js";
import { SupportModule } from "./support/support.module.js";
import { HealthModule } from "./health/health.module.js";
import { DebugModule } from "./debug/debug.module.js";
import { DishesModule } from "./dishes/dishes.module.js";
import { OrdersModule } from "./orders/orders.module.js";
import { RestaurantsModule } from "./restaurants/restaurants.module.js";
import { QueueModule } from "./queue/queue.module.js";
import { JobsModule } from "./jobs/jobs.module.js";
import { OpsModule } from "./ops/ops.module.js";
import { ConcurrencyDemoModule } from "./concurrency/concurrency.module.js";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // level from LOG_LEVEL, pretty only when NODE_ENV=development; see config/logger.config.ts
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => loggerConfig(config),
    }),
    // ONE named throttler, "default": every route gets it, and @Throttle on a route REPLACES its numbers.
    // (Two named throttlers would BOTH apply to every route, and the strict one would throttle the whole API.)
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        errorMessage: "Too many requests", // the filter puts this in Day 58's five-field body
        throttlers: [{ name: "default", ttl: 60_000, limit: Number(config.get("THROTTLE_LIMIT") ?? 600) }],
      }),
    }),
    StorageModule, // uploaded files, behind an interface
    EventEmitterModule.forRoot(), // the in-process bus between OrdersService and the gateway (not a queue: Day 68)
    RealtimeModule,
    AiModule, // the AI provider behind an interface (fake in development)
    SupportModule,
    QueueModule, // Day 68: Redis, the queues' connection, and the idempotency marks
    JobsModule, // Day 68: the workers (confirmation emails, support triage, the orphan sweep) and the scheduler
    OpsModule, // Day 68: event-loop lag and queue depth, logged
    HealthModule,
    UsersModule,
    AuthModule,
    OrdersModule,
    RestaurantsModule,
    DishesModule,
    ...(process.env.NODE_ENV === "production" ? [] : [ConcurrencyDemoModule]), // blocks the loop on purpose: development only
    ...(process.env.NODE_ENV === "production" ? [] : [DebugModule]),
  ],
  providers: [
    // APP_* tokens build these through the container, so they can inject services.
    // Order matters: ThrottlerGuard, then JwtAuthGuard (it sets request.user), then RolesGuard (it reads it).
    { provide: APP_GUARD, useClass: ThrottlerGuard }, // first: refuse a flood before verifying a single token
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
    { provide: APP_INTERCEPTOR, useClass: TimeoutInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Stage 1: before routing. Declaration order is run order.
    consumer.apply(RequestIdMiddleware).forRoutes("*");
  }
}

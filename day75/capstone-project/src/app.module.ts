import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { LoggerModule } from "nestjs-pino";
import { AuthModule } from "./auth/auth.module.js";
import { JwtAuthGuard } from "./auth/guards/jwt-auth.guard.js";
import { RolesGuard } from "./common/guards/roles.guard.js";
import { LoggingInterceptor } from "./common/interceptors/logging.interceptor.js";
import { TimeoutInterceptor } from "./common/interceptors/timeout.interceptor.js";
import { loggerConfig } from "./config/logger.config.js";
import { validateEnv } from "./config/validate-env.js";
import { isProductionRuntime } from "./config/runtime.config.js";
import { AllExceptionsFilter } from "./common/filters/all-exceptions.filter.js";
import { EdgeValidationPipe } from "./common/pipes/edge-validation.pipe.js";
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
import { PrismaModule } from "./prisma/prisma.module.js";

const production = isProductionRuntime();

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    PrismaModule, // one process-wide PrismaClient; repositories inject the exported service
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => loggerConfig(config),
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        errorMessage: "Too many requests",
        throttlers: [{ name: "default", ttl: 60_000, limit: Number(config.get("THROTTLE_LIMIT") ?? 600) }],
      }),
    }),
    StorageModule,
    EventEmitterModule.forRoot(),
    RealtimeModule,
    AiModule,
    SupportModule,
    QueueModule,
    JobsModule,
    OpsModule,
    HealthModule,
    UsersModule,
    AuthModule,
    OrdersModule,
    RestaurantsModule,
    DishesModule,
    ...(!production ? [ConcurrencyDemoModule] : []),
    ...(!production ? [DebugModule] : []),
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
    { provide: APP_INTERCEPTOR, useClass: TimeoutInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_PIPE, useClass: EdgeValidationPipe },
  ],
})
export class AppModule {}

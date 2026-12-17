# Addis Eats — Day 70 architecture inventory

This graph is taken from the Nest module imports on the Day 69 main branch. It is not the generic example from the teaching deck.

## Module graph

```mermaid
flowchart TD
  App[AppModule]
  Config[ConfigModule<br/>global + validateEnv]
  Logger[LoggerModule]
  Throttle[ThrottlerModule]
  Events[EventEmitterModule]
  Storage[StorageModule]
  AI[AiModule]
  Queue[QueueModule<br/>BullMQ / Redis]
  Users[UsersModule]
  Auth[AuthModule]
  Restaurants[RestaurantsModule]
  Dishes[DishesModule]
  Orders[OrdersModule]
  Support[SupportModule]
  Notifications[NotificationsModule]
  Realtime[RealtimeModule]
  Maintenance[MaintenanceModule]
  Jobs[JobsModule]
  Ops[OpsModule]
  Health[HealthModule]
  Debug[DebugModule<br/>development only]
  Concurrency[ConcurrencyDemoModule<br/>development only]

  App --> Config
  App --> Logger
  App --> Throttle
  App --> Events
  App --> Storage
  App --> AI
  App --> Queue
  App --> Users
  App --> Auth
  App --> Restaurants
  App --> Dishes
  App --> Orders
  App --> Support
  App --> Notifications
  App --> Realtime
  App --> Maintenance
  App --> Jobs
  App --> Ops
  App --> Health
  App -.-> Debug
  App -.-> Concurrency

  Auth --> Users
  Dishes --> Restaurants
  Orders --> Restaurants
  Orders --> Dishes
  Orders --> Notifications
  Notifications --> Users
  Notifications --> Restaurants
  Realtime --> Orders
  Realtime --> Dishes
  Realtime --> Restaurants
  Jobs --> Orders
  Jobs --> Notifications
  Jobs --> Support
  Jobs --> Users
  Jobs --> Maintenance
```

The dashed edges are conditional imports: those modules are omitted when `NODE_ENV=production`. BullMQ queues are registered by the feature modules that consume them; `QueueModule` owns the shared Redis connection and job marks. `MaintenanceModule` owns the scheduler and orphan-sweep service.

## Inventory — fourteen concerns and their owners

| Concern | Implementation | Owning files / directories |
|---|---|---|
| Resources | Restaurants, dishes, orders and users | `src/restaurants/`, `src/dishes/`, `src/orders/`, `src/users/` |
| Validation | DTO decorators and one edge-aware validation pipe | `src/**/dto/`, `src/common/pipes/edge-validation.pipe.ts` |
| Errors | Domain-to-HTTP mapping and one five-field response | `src/common/filters/all-exceptions.filter.ts` |
| Logging | Pino configuration, request logging and handler metadata | `src/config/logger.config.ts`, `src/common/interceptors/logging.interceptor.ts` |
| API documentation | Swagger setup and committed OpenAPI snapshot | `src/config/swagger.setup.ts`, `openapi.json` |
| Authentication | Argon2, JWT access/refresh tokens and rotation | `src/auth/`, `src/users/` |
| Authorisation | Role guard, policy decorators and resource policies | `src/common/guards/`, `src/common/decorators/`, `src/common/policies/` |
| Security | Helmet, CORS, body limits, throttling and environment validation | `src/main.ts`, `src/app.module.ts`, `src/config/validate-env.ts` |
| File storage | Storage interface, local implementation and image pipeline | `src/common/storage/`, `src/common/images/`, `src/config/storage.config.ts` |
| Notifications | Notification orchestration, mailer interface and templates | `src/notifications/`, `src/mail/` |
| Real-time | Socket.IO gateways and event contracts | `src/realtime/`, `src/orders/order.events.ts` |
| AI | Provider interface, fake/real adapters, decorators and prompts | `src/common/ai/`, `src/support/prompts/`, `src/support/triage.service.ts` |
| Jobs | BullMQ processors, queues, scheduler and operational watchers | `src/jobs/`, `src/queue/`, `src/maintenance/`, `src/ops/` |
| Tests | Unit specs, security/feature matrices and HTTP regression collection | `src/**/*.spec.ts`, `*.sh`, `postman/`, `scripts/` |

## Actual boundaries and dependency direction

- `AuthModule` imports `UsersModule`; it does not own the user repository.
- `DishesModule` imports `RestaurantsModule`.
- `OrdersModule` imports restaurants, dishes and notifications. It emits order events; the real-time gateway listens rather than being called by the order service.
- `RealtimeModule` imports the resource modules needed to authorise a socket subscription. Socket permissions are checked with the same policy used by HTTP.
- `JobsModule` is a consumer/orchestrator: it imports the services whose work its processors perform. Feature modules do not import the worker module.
- `NotificationsModule` imports users and restaurants to resolve the recipient and restaurant details. It does not import orders.
- There is no `CommonModule` Nest module. `src/common/` is a folder of shared guards, policies, decorators, pipes, filters, interfaces and helpers; storage and AI are their own Nest modules.
- The current module graph contains no intentional `forwardRef()` relationship. Confirm the live count with `npm run audit:integration`.

## Cross-cutting request pipeline

The application-wide order is:

1. Request ID middleware in `main.ts`, registered before the body parsers so early client errors can be correlated.
2. Helmet, exact-origin CORS, static assets and the 100 KB parsers in `main.ts`.
3. Global guards in `AppModule`: throttling, JWT authentication, then role checks.
4. Global interceptors in `AppModule`: request logging, then timeout.
5. Global validation pipe and exception filter in `AppModule`.

The order of the guards is intentional: a flood is rejected before JWT verification, and role checks run only after authentication has populated the request user. The pipe and filter are application-wide providers too; HTTP adapter setup (headers, CORS, body parsers and the early request ID) remains in `main.ts`.

## Bootstrap and route inventory

Use a real startup log for the registered route count; do not infer it from the size of the OpenAPI file:

```bash
npm run start:dev 2>&1 | tee /tmp/addis-eats-startup.log
```

In another terminal:

```bash
grep -c 'Mapped {' /tmp/addis-eats-startup.log
grep 'Mapped {' /tmp/addis-eats-startup.log
```

Review the route list for public decorators, route-level roles/policies and development-only endpoints. The Debug and Concurrency Demo modules are not mounted in production.

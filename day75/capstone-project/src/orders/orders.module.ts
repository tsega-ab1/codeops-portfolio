import { Module } from "@nestjs/common";
import { DishesModule } from "../dishes/dishes.module.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { RestaurantsModule } from "../restaurants/restaurants.module.js";
import { OrderPolicy } from "../common/policies/order.policy.js";
import { DeliveryFeesController } from "./delivery-fees.controller.js";
import { ORDER_REPOSITORY, PrismaOrderRepository } from "./order.repository.js";
import { OrdersController } from "./orders.controller.js";
import { OrdersService } from "./orders.service.js";
import { RestaurantOrdersController } from "./restaurant-orders.controller.js";

@Module({
  imports: [RestaurantsModule, DishesModule, NotificationsModule],
  controllers: [OrdersController, RestaurantOrdersController, DeliveryFeesController],
  providers: [
    OrdersService,
    OrderPolicy,
    { provide: ORDER_REPOSITORY, useClass: PrismaOrderRepository },
  ],
  exports: [OrdersService, OrderPolicy],
})
export class OrdersModule {}

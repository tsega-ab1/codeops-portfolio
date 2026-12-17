import { Injectable } from "@nestjs/common";
import { OnEvent } from "@nestjs/event-emitter";
import { ORDER_DOMAIN_EVENTS } from "../orders/order.events.js";
import type { OrderStatusChanged } from "../orders/order.events.js";
import { NotificationsService } from "./notifications.service.js";

/** Bridges a domain fact to the notification queue without adding transport knowledge to OrdersService. */
@Injectable()
export class OrderStatusNotificationListener {
  constructor(private readonly notifications: NotificationsService) {}

  @OnEvent(ORDER_DOMAIN_EVENTS.statusChanged)
  onStatusChanged({ order, from }: OrderStatusChanged): void {
    this.notifications.orderStatusChanged(order.id, from, order.status);
  }
}

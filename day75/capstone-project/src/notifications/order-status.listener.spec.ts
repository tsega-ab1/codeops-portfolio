import { OrderStatusNotificationListener } from "./order-status.listener.js";
import type { NotificationsService } from "./notifications.service.js";
import type { OrderStatusChanged } from "../orders/order.events.js";

describe("OrderStatusNotificationListener", () => {
  it("maps one domain transition to the queue-facing notification service", () => {
    const notifications = { orderStatusChanged: jest.fn() } as unknown as NotificationsService;
    const listener = new OrderStatusNotificationListener(notifications);
    const event = {
      from: "PREPARING",
      order: {
        id: 42,
        customer: "Almaz",
        customerId: 2,
        area: "Bole",
        status: "ON_THE_WAY",
        restaurantId: 1,
        paymentMethod: "CASH",
        dishes: [],
        totalSantim: 1000,
      },
    } as OrderStatusChanged;

    listener.onStatusChanged(event);

    expect(notifications.orderStatusChanged).toHaveBeenCalledWith(42, "PREPARING", "ON_THE_WAY");
  });
});

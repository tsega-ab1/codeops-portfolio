import { UnrecoverableError } from "bullmq";
import type { Job } from "bullmq";
import { OrderNotFoundError } from "../orders/order.errors.js";
import type { OrdersService } from "../orders/orders.service.js";
import type { NotificationsService } from "../notifications/notifications.service.js";
import { JOB } from "../queue/queue.constants.js";
import { NotificationsProcessor } from "./notifications.processor.js";

describe("NotificationsProcessor: order status jobs", () => {
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
  const makeJob = (data: unknown): Job =>
    ({ name: JOB.orderStatusChanged, data }) as Job;

  it("loads the order by id and sends the recorded transition", async () => {
    const order = { id: 42, customerId: 2, status: "ON_THE_WAY" };
    const orders = { find: jest.fn().mockReturnValue(order) } as unknown as OrdersService;
    const notifications = { deliverStatusUpdate: jest.fn().mockResolvedValue(true) } as unknown as NotificationsService;
    const processor = new NotificationsProcessor(logger as never, orders, notifications);

    await processor.process(makeJob({ orderId: 42, from: "PREPARING", to: "ON_THE_WAY" }));

    expect(orders.find).toHaveBeenCalledWith(42);
    expect(notifications.deliverStatusUpdate).toHaveBeenCalledWith(order, "PREPARING", "ON_THE_WAY");
  });

  it("rejects malformed status job data as unrecoverable", async () => {
    const orders = { find: jest.fn() } as unknown as OrdersService;
    const notifications = { deliverStatusUpdate: jest.fn() } as unknown as NotificationsService;
    const processor = new NotificationsProcessor(logger as never, orders, notifications);

    await expect(processor.process(makeJob({ orderId: "42", from: "PENDING", to: "PREPARING" })))
      .rejects.toBeInstanceOf(UnrecoverableError);
    expect(orders.find).not.toHaveBeenCalled();
  });

  it("does not retry a job for an order that no longer exists", async () => {
    const orders = { find: jest.fn().mockImplementation(() => { throw new OrderNotFoundError(42); }) } as unknown as OrdersService;
    const notifications = { deliverStatusUpdate: jest.fn() } as unknown as NotificationsService;
    const processor = new NotificationsProcessor(logger as never, orders, notifications);

    await expect(processor.process(makeJob({ orderId: 42, from: "PREPARING", to: "ON_THE_WAY" })))
      .rejects.toBeInstanceOf(UnrecoverableError);
    expect(notifications.deliverStatusUpdate).not.toHaveBeenCalled();
  });
});

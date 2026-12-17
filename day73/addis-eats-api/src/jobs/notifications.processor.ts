import { OnWorkerEvent, Processor, WorkerHost } from "@nestjs/bullmq";
import { UnrecoverableError } from "bullmq";
import type { Job } from "bullmq";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { NotificationsService } from "../notifications/notifications.service.js";
import { OrderNotFoundError } from "../orders/order.errors.js";
import { OrdersService } from "../orders/orders.service.js";
import { JOB, NOTIFICATIONS_QUEUE } from "../queue/queue.constants.js";
import { ORDER_STATUSES } from "../orders/order.types.js";
import type { OrderStatus } from "../orders/order.types.js";
import { logCompleted, logFailed } from "./job-log.js";

// THROWING IS HOW A JOB FAILS: no status codes, no filters. A throw here is retried with backoff; after the last attempt the job
// stays in the failed set. UnrecoverableError skips the retries: use it only when trying again can never help.
@Processor(NOTIFICATIONS_QUEUE, { concurrency: 5 })
export class NotificationsProcessor extends WorkerHost {
  constructor(
    @InjectPinoLogger(NotificationsProcessor.name) private readonly logger: PinoLogger,
    private readonly orders: OrdersService,
    private readonly notifications: NotificationsService,
  ) {
    super();
  }

  async process(job: Job<{ orderId: number; from?: OrderStatus; to?: OrderStatus; requestId?: string }>): Promise<void> {
    const candidate = job.data?.requestId;
    const requestId = typeof candidate === "string" && /^[A-Za-z0-9._-]{1,128}$/.test(candidate) ? candidate : undefined;
    this.logger.info({ job: job.name, jobId: job.id, ...(requestId ? { requestId } : {}) }, "job started");

    switch (job.name) {
      case JOB.orderConfirmed: {
        const orderId = job.data?.orderId;
        if (!Number.isInteger(orderId)) throw new UnrecoverableError("order-confirmed needs an integer orderId");
        let order;
        try {
          order = this.orders.find(orderId); // the payload was an ID: read the order as it is NOW
        } catch (error) {
          // a cancelled order must not get a confirmation, and no number of retries will bring it back
          if (error instanceof OrderNotFoundError) throw new UnrecoverableError(`order ${orderId} no longer exists`);
          throw error;
        }
        await this.notifications.deliverConfirmation(order, true, requestId); // throws when the send fails: BullMQ retries with backoff
        return;
      }
      case JOB.orderStatusChanged: {
        const { orderId, from, to } = job.data ?? {};
        const isStatus = (value: unknown): value is OrderStatus =>
          typeof value === "string" && ORDER_STATUSES.some((status) => status === value);
        if (!Number.isInteger(orderId) || !isStatus(from) || !isStatus(to)) {
          throw new UnrecoverableError("order-status-changed needs an integer orderId and valid from/to statuses");
        }
        let order;
        try {
          order = this.orders.find(orderId);
        } catch (error) {
          if (error instanceof OrderNotFoundError) {
            throw new UnrecoverableError(`order ${orderId} no longer exists`);
          }
          throw error;
        }
        await this.notifications.deliverStatusUpdate(order, from, to);
        return;
      }
      default:
        throw new UnrecoverableError(`unknown job ${job.name}`);
    }
  }

  @OnWorkerEvent("completed")
  onCompleted(job: Job): void {
    logCompleted(this.logger, job);
  }

  @OnWorkerEvent("failed")
  onFailed(job: Job | undefined, error: Error): void {
    logFailed(this.logger, job, error);
  }
}

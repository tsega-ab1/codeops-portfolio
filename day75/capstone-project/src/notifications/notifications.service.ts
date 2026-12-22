import { InjectQueue } from "@nestjs/bullmq";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue } from "bullmq";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { formatEtb } from "../common/money.js";
import { withTimeout } from "../common/with-timeout.js";
import { envMs } from "../config/queue.config.js";
import { appUrl } from "../mail/mail.config.js";
import { maskEmailsIn } from "../mail/mask-email.js";
import { MAILER } from "../mail/mailer.service.js";
import type { MailerService } from "../mail/mailer.service.js";
import { renderOrderConfirmed } from "../mail/render-template.js";
import type { Order, OrderStatus } from "../orders/order.types.js";
import { JobMarks } from "../queue/job-marks.js";
import { JOB, NOTIFICATIONS_QUEUE, jobIds } from "../queue/queue.constants.js";
import { RestaurantsService } from "../restaurants/restaurants.service.js";
import { UsersService } from "../users/users.service.js";
import { SentLedger } from "./sent-ledger.js";

// ONE place that decides what to say, to whom, and when. Controllers never mention mail; when SMS arrives, THIS changes and nothing else.
@Injectable()
export class NotificationsService {
  constructor(
    @InjectPinoLogger(NotificationsService.name) private readonly logger: PinoLogger,
    @Inject(MAILER) private readonly mailer: MailerService,
    private readonly users: UsersService,
    private readonly restaurants: RestaurantsService,
    private readonly ledger: SentLedger,
    private readonly config: ConfigService,
    // Both optional on purpose: a unit test builds this class without Redis and gets Day 65's behaviour (send in-process).
    @Optional() @InjectQueue(NOTIFICATIONS_QUEUE) private readonly queue?: Queue,
    @Optional() private readonly marks?: JobMarks,
  ) {}

  // Domain listener calls this without awaiting it: the request path only emits an in-process event.
  // Redis stores the notification job; a worker sends the email with retry and idempotency.
  orderStatusChanged(orderId: number, from: OrderStatus, to: OrderStatus): void {
    if (this.queue === undefined) {
      this.logger.warn({ orderId, from, to }, "status notification not queued: notifications queue is not configured");
      return;
    }
    void this.enqueueStatusChange(orderId, from, to).catch((error: unknown) => {
      this.logger.error({ orderId, from, to, error: describe(error) }, `status notification could not be queued for order ${orderId}`);
    });
  }

  private async enqueueStatusChange(orderId: number, from: OrderStatus, to: OrderStatus): Promise<void> {
    const queue = this.queue;
    if (queue === undefined) return;
    const timeoutMs = envMs(this.config.get<string>("QUEUE_ADD_TIMEOUT_MS"), 1_500);
    await withTimeout(
      queue.add(
        JOB.orderStatusChanged,
        { orderId, from, to },
        { jobId: jobIds.orderStatusChanged(orderId, to) },
      ),
      timeoutMs,
      "queue.add order status",
    );
    this.logger.info({ orderId, from, to }, "order status notification queued");
  }

  // Worker-only path: a thrown mail failure makes BullMQ retry with backoff. The request handler never calls this.
  async deliverStatusUpdate(order: Order, from: OrderStatus, to: OrderStatus): Promise<boolean> {
    if (order.customerId === undefined) {
      this.logger.warn({ orderId: order.id }, "no status notification: order has no customer owner");
      return false;
    }
    const owner = await this.users.findById(order.customerId);
    if (!owner || owner.id !== order.customerId) {
      this.logger.error({ orderId: order.id, customerId: order.customerId }, "status notification not sent: order owner could not be resolved");
      return false;
    }

    const key = `order-status:${order.id}:${to}`;
    if (await this.alreadyDone(key, true)) {
      this.logger.info({ orderId: order.id, to }, "status notification already sent: skipped");
      return false;
    }
    if (!this.ledger.claim(key)) {
      this.logger.info({ orderId: order.id, to }, "status notification already claimed: skipped");
      return false;
    }

    const subject = `Update for your Addis Eats order #${order.id}`;
    const text = `Your order #${order.id} status changed from ${from} to ${to}. Open Addis Eats to see the latest order details.`;
    const html = `<p>Your order <strong>#${order.id}</strong> status changed from <strong>${from}</strong> to <strong>${to}</strong>.</p><p>Open Addis Eats to see the latest order details.</p>`;

    try {
      await this.mailer.send({ to: owner.email, subject, html, text, idempotencyKey: key });
      this.logger.info({ orderId: order.id, userId: owner.id, from, to }, "order status notification sent");
    } catch (error) {
      this.ledger.release(key);
      throw error;
    }

    await this.markDone(key);
    return true;
  }

  // DAY 68: the order is saved, so the confirmation becomes a JOB: a durable record in Redis that a worker will do, retry and log.
  // This still returns at once and never throws, and it deliberately does not make the request wait for Redis beyond a short timeout.
  //
  // THE DECISION (docs/day68-decisions.md): placing an order must NOT depend on Redis. If the queue write fails or times out, the
  // confirmation is sent in-process exactly as on Day 65 (best effort) and the failure is logged at ERROR so somebody sees it.
  orderPlaced(order: Order, requestId?: string): void {
    void this.enqueueConfirmation(order, requestId).catch((error: unknown) => {
      this.logger.error({ orderId: order.id, ...(requestId ? { requestId } : {}), error: describe(error) }, `confirmation could not be queued or sent for order ${order.id}`);
    });
  }

  private async enqueueConfirmation(order: Order, requestId?: string): Promise<void> {
    if (this.queue === undefined) {
      await this.confirmOrder(order, requestId); // no queue wired: Day 65's behaviour
      return;
    }
    try {
      const timeoutMs = envMs(this.config.get<string>("QUEUE_ADD_TIMEOUT_MS"), 1_500);
      // the payload is an ID, never the order: the job may run minutes later, after the order has changed
      await withTimeout(
        this.queue.add(JOB.orderConfirmed, { orderId: order.id, ...(requestId ? { requestId } : {}) }, { jobId: jobIds.orderConfirmed(order.id) }),
        timeoutMs,
        "queue.add",
      );
      this.logger.info({ orderId: order.id, ...(requestId ? { requestId } : {}) }, "confirmation queued");
    } catch (error) {
      this.logger.error({ orderId: order.id, ...(requestId ? { requestId } : {}), error: describe(error) }, `queue unavailable: confirming order ${order.id} in-process instead`);
      await this.confirmOrder(order, requestId);
    }
  }

  // Day 65's contract, unchanged: resolves true when a message was sent, false when nothing was, and NEVER rejects for a failure.
  async confirmOrder(order: Order, requestId?: string): Promise<boolean> {
    try {
      return await this.deliverConfirmation(order, false, requestId);
    } catch (error) {
      this.logger.error({ orderId: order.id, ...(requestId ? { requestId } : {}), error: describe(error) }, `confirmation failed for order ${order.id}`);
      return false;
    }
  }

  // The WORKER's version: it THROWS when the send fails, because a throw is how a job asks to be retried.
  // true = a message went out now; false = nothing to do (a duplicate, or no owner), which is a success for the job.
  // strict: with the Redis mark unreachable, a worker must fail and retry (it cannot know whether this was already sent);
  // the in-process fallback must not (Redis being down is exactly why it is running, and a missing email is worse than a rare duplicate).
  async deliverConfirmation(order: Order, strict = true, requestId?: string): Promise<boolean> {
    const key = `order-confirmed:${order.id}`;

    // The recipient is the USER WHO OWNS THE ORDER, resolved here: never an address from a request body (Day 62's ownership
    // question, applied to a recipient). The commonest email breach is not an attack; it is a loop that sends one customer's receipt to another.
    if (order.customerId === undefined) {
      this.logger.warn({ orderId: order.id }, "no confirmation: the order has no owner");
      return false;
    }
    const owner = await this.users.findById(order.customerId);
    if (!owner || owner.id !== order.customerId) {
      this.logger.error({ orderId: order.id, customerId: order.customerId }, "confirmation NOT sent: the order's owner could not be resolved");
      return false;
    }

    // 1 - the DURABLE mark (Redis): survives a restart, and is shared by every instance
    if (await this.alreadyDone(key, strict)) {
      this.logger.info({ orderId: order.id }, "confirmation already sent (durable mark): skipped");
      return false;
    }
    // 2 - the in-process claim (Day 65): two calls arriving together in ONE process cannot both pass
    if (!this.ledger.claim(key)) {
      this.logger.info({ orderId: order.id }, "confirmation already sent: skipped");
      return false;
    }

    try {
      const restaurant = this.restaurants.findOne(order.restaurantId);
      const orderUrl = `${appUrl({ ...process.env, APP_URL: this.config.get<string>("APP_URL") })}/orders/${order.id}`;
      const total = formatEtb(order.totalSantim);
      // The subject is written for the LOCK SCREEN: about forty characters are all most people ever read.
      const subject = `Your ${oneLine(restaurant.name)} order is confirmed — ${total}`;

      const { html, text } = await renderOrderConfirmed({
        id: order.id,
        customer: oneLine(order.customer),
        restaurantName: oneLine(restaurant.name),
        area: order.area,
        subject,
        total,
        orderUrl,
        lines: groupLines(order),
      });

      await this.mailer.send({ to: owner.email, subject, html, text, idempotencyKey: key });
      this.logger.info({ orderId: order.id, userId: owner.id, ...(requestId ? { requestId } : {}) }, "confirmation sent"); // an id, never the address
    } catch (error) {
      this.ledger.release(key); // a failure must not block a retry
      throw error; // the worker retries; the in-process path logs it (confirmOrder)
    }

    await this.markDone(key); // as soon as possible after the send: the window between the two is the only place a duplicate can come from
    return true;
  }

  private async alreadyDone(key: string, strict: boolean): Promise<boolean> {
    if (this.marks === undefined) return false;
    try {
      return await this.marks.has(key);
    } catch (error) {
      if (strict) throw error;
      this.logger.warn({ error: describe(error) }, "durable mark unreachable: sending anyway");
      return false;
    }
  }

  // NEVER throws: the email has already gone, and failing the job now would make the retry send it AGAIN
  private async markDone(key: string): Promise<void> {
    if (this.marks === undefined) return;
    try {
      await this.marks.set(key);
    } catch (error) {
      this.logger.warn({ key, error: describe(error) }, "sent, but the durable mark could not be written: a duplicate is possible");
    }
  }
}

// A name from a person never gets to add lines to a subject or a text body
const oneLine = (value: string): string => value.replace(/[\r\n\t]+/g, " ").trim();

// The order stores one entry per item ordered; a receipt shows "2 x Doro Wat   480.00 ETB"
function groupLines(order: Order): { quantity: number; name: string; lineTotal: string }[] {
  const groups = new Map<string, { quantity: number; name: string; priceSantim: number }>();
  for (const dish of order.dishes) {
    const key = `${dish.name}\u0000${dish.priceSantim}`;
    const group = groups.get(key) ?? { quantity: 0, name: oneLine(dish.name), priceSantim: dish.priceSantim };
    group.quantity += 1;
    groups.set(key, group);
  }
  return [...groups.values()].map((g) => ({ quantity: g.quantity, name: g.name, lineTotal: formatEtb(g.quantity * g.priceSantim) }));
}

// An error message from a provider often quotes the recipient address: mask it before it reaches a log
function describe(error: unknown): { name: string; message: string } {
  return error instanceof Error ? { name: error.name, message: maskEmailsIn(error.message) } : { name: "Error", message: maskEmailsIn(String(error)) };
}

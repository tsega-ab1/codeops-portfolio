import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { formatEtb } from "../common/money.js";
import { appUrl } from "../mail/mail.config.js";
import { maskEmailsIn } from "../mail/mask-email.js";
import { MAILER } from "../mail/mailer.service.js";
import type { MailerService } from "../mail/mailer.service.js";
import { renderOrderConfirmed } from "../mail/render-template.js";
import type { Order } from "../orders/order.types.js";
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
  ) {}

  // Called by OrdersService after the order is saved. It returns IMMEDIATELY and never throws: the order has succeeded, whatever
  // happens to the email. The .catch is the whole point: an unhandled promise rejection terminates the Node process by default, so
  // without it a mail provider having a bad afternoon would take the entire API down.
  // TODAY a failed send means a missing confirmation and a log line. Day 68's queue retries it until it works.
  orderPlaced(order: Order): void {
    void this.confirmOrder(order).catch((error: unknown) => {
      this.logger.error({ orderId: order.id, error: describe(error) }, `confirmation failed for order ${order.id}`);
    });
  }

  // Resolves true when a message was sent, false when nothing was (a duplicate, no owner, or a failure). Never rejects for a send failure.
  async confirmOrder(order: Order): Promise<boolean> {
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
      this.logger.info({ orderId: order.id, userId: owner.id }, "confirmation sent"); // an id, never the address
      return true;
    } catch (error) {
      this.ledger.release(key); // a failure must not block a retry
      this.logger.error({ orderId: order.id, error: describe(error) }, `confirmation failed for order ${order.id}`);
      return false;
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

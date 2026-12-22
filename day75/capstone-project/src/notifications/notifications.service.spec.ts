import type { ConfigService } from "@nestjs/config";
import type { PinoLogger } from "nestjs-pino";
import type { MailerService, SendMailInput } from "../mail/mailer.service.js";
import type { Order } from "../orders/order.types.js";
import type { RestaurantsService } from "../restaurants/restaurants.service.js";
import type { UsersService } from "../users/users.service.js";
import { NotificationsService } from "./notifications.service.js";
import { SentLedger } from "./sent-ledger.js";

const users = new Map([
  [2, { id: 2, email: "almaz@example.et" }],
  [3, { id: 3, email: "dawit@example.et" }],
]);

function setup(restaurantName = "Yod Abyssinia", queue?: { add: jest.Mock }) {
  const sent: SendMailInput[] = [];
  const mailer = { send: jest.fn(async (input: SendMailInput) => void sent.push(input)) };
  const calls = { info: [] as unknown[][], warn: [] as unknown[][], error: [] as unknown[][] };
  const logger = {
    info: (...a: unknown[]) => calls.info.push(a),
    warn: (...a: unknown[]) => calls.warn.push(a),
    error: (...a: unknown[]) => calls.error.push(a),
  } as unknown as PinoLogger;
  const service = new NotificationsService(
    logger,
    mailer as MailerService,
    { findById: async (id: number) => users.get(id) } as unknown as UsersService,
    { findOne: () => ({ id: 1, name: restaurantName }) } as unknown as RestaurantsService,
    new SentLedger(),
    { get: () => undefined } as unknown as ConfigService,
    queue as never,
  );
  return { service, mailer, sent, calls, queue };
}

const order = (over: Partial<Order> = {}): Order => ({
  id: 4821, customer: "Almaz Bekele", customerId: 2, area: "Bole", status: "PENDING", restaurantId: 1, paymentMethod: "CASH",
  dishes: [{ name: "Doro Wat", priceSantim: 24000 }, { name: "Doro Wat", priceSantim: 24000 }, { name: "Injera", priceSantim: 1500 }],
  totalSantim: 49500, ...over,
});
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("NotificationsService: the order confirmation", () => {
  describe("what is sent, and to whom", () => {
    it("goes to the address of the USER WHO OWNS THE ORDER, resolved from the order, never from anything else", async () => {
      const { service, sent } = setup();
      await service.confirmOrder(order({ customerId: 3 }));
      expect(sent).toHaveLength(1);
      expect(sent[0]?.to).toBe("dawit@example.et");
    });

    it("has a subject you can read on a lock screen: the restaurant and the total", async () => {
      const { service, sent } = setup();
      await service.confirmOrder(order());
      expect(sent[0]?.subject).toBe("Your Yod Abyssinia order is confirmed — 495.00 ETB");
      expect(sent[0]!.subject.length).toBeLessThanOrEqual(60);
    });

    it("renders HTML that carries every fact: restaurant, lines, total, area, order number and ONE link back", async () => {
      const { service, sent } = setup();
      await service.confirmOrder(order());
      const html = sent[0]!.html;
      expect(html).toContain("Your order is confirmed");
      expect(html).toContain("Yod Abyssinia has your order");
      expect(html).toMatch(/2\s*×\s*Doro Wat/);
      expect(html).toContain("480.00 ETB");
      expect(html).toMatch(/1\s*×\s*Injera/);
      expect(html).toContain("495.00 ETB");
      expect(html).toContain("Delivering to Bole");
      expect(html).toContain("Order #4821");
      // a receipt, not an interface: exactly ONE external reference, the link back. That also means no web font (MJML imports a
      // Google font if the font stack names one: a request to a third party from the customer's mail client) and no tracking pixel.
      expect(html.match(/(?:href|src)="https?:\/\//g)).toHaveLength(1);
      expect(html).toContain('href="http://localhost:5173/orders/4821"');
      expect(html).not.toContain("<img");
      expect(html).not.toContain("fonts.googleapis.com");
    });

    it("renders a plain-text version that carries EVERY fact the HTML does", async () => {
      const { service, sent } = setup();
      await service.confirmOrder(order());
      const text = sent[0]!.text;
      for (const fact of ["Your order is confirmed", "Selam Almaz Bekele", "Yod Abyssinia has your order", "2 x Doro Wat", "480.00 ETB", "1 x Injera", "15.00 ETB", "Total: 495.00 ETB", "Delivering to Bole", "Order #4821", "http://localhost:5173/orders/4821"]) {
        expect(text).toContain(fact);
      }
    });

    it("sends an idempotency key that says when it may be sent again: once, ever", async () => {
      const { service, sent } = setup();
      await service.confirmOrder(order());
      expect(sent[0]?.idempotencyKey).toBe("order-confirmed:4821");
    });
  });

  describe("content from people is never trusted", () => {
    it("escapes HTML in a customer's or a restaurant's name, and leaves the plain text unescaped", async () => {
      const { service, sent } = setup("Yod's <b>Best</b> & Co");
      await service.confirmOrder(order({ customer: "<script>alert(1)</script>" }));
      expect(sent[0]!.html).not.toContain("<script>alert(1)</script>");
      expect(sent[0]!.html).not.toContain("<b>Best</b>");
      expect(sent[0]!.html).toContain("&lt;script&gt;");
      expect(sent[0]!.text).toContain("Yod's <b>Best</b> & Co has your order"); // text is not HTML: no &amp; and no &#x27;
    });

    it("cannot be made to add a header or a line to the subject", async () => {
      const { service, sent } = setup("Yod\r\nBcc: someone@example.et");
      await service.confirmOrder(order());
      expect(sent[0]!.subject).not.toMatch(/[\r\n]/);
    });
  });

  describe("what is refused (the tests that catch a loop sending one customer's receipt to another)", () => {
    it("sends NOTHING for an order with no owner, and says so", async () => {
      const { service, sent, calls } = setup();
      expect(await service.confirmOrder(order({ customerId: undefined }))).toBe(false);
      expect(sent).toHaveLength(0);
      expect(calls.warn).toHaveLength(1);
    });
    it("sends NOTHING when the owner cannot be found, and says so loudly", async () => {
      const { service, sent, calls } = setup();
      expect(await service.confirmOrder(order({ customerId: 99 }))).toBe(false);
      expect(sent).toHaveLength(0);
      expect(calls.error).toHaveLength(1);
    });
  });

  describe("exactly once", () => {
    it("sends ONE message when the same order is announced twice", async () => {
      const { service, mailer } = setup();
      expect(await service.confirmOrder(order())).toBe(true);
      expect(await service.confirmOrder(order())).toBe(false);
      expect(mailer.send).toHaveBeenCalledTimes(1);
    });
    it("sends ONE message even when two announcements arrive at the same moment", async () => {
      const { service, mailer } = setup();
      await Promise.all([service.confirmOrder(order()), service.confirmOrder(order())]);
      expect(mailer.send).toHaveBeenCalledTimes(1);
    });
    it("sends one message PER ORDER: a different order is a different key", async () => {
      const { service, mailer } = setup();
      await service.confirmOrder(order({ id: 1 }));
      await service.confirmOrder(order({ id: 2 }));
      expect(mailer.send).toHaveBeenCalledTimes(2);
    });
  });

  describe("a mail outage must not fail an order", () => {
    it("never throws when the mailer fails: it logs, and returns false", async () => {
      const { service, mailer, calls } = setup();
      mailer.send.mockRejectedValueOnce(new Error("provider is down"));
      await expect(service.confirmOrder(order())).resolves.toBe(false);
      expect(calls.error).toHaveLength(1);
    });
    it("lets a retry send after a failure (a failure releases the claim)", async () => {
      const { service, mailer } = setup();
      mailer.send.mockRejectedValueOnce(new Error("provider is down"));
      expect(await service.confirmOrder(order())).toBe(false);
      expect(await service.confirmOrder(order())).toBe(true);
    });
    it("orderPlaced returns at once with nothing, and a failing mailer produces a log line, not an unhandled rejection", async () => {
      const { service, mailer, calls } = setup();
      mailer.send.mockRejectedValue(new Error("provider is down"));
      expect(service.orderPlaced(order())).toBeUndefined();
      await settle();
      await settle();
      expect(calls.error.length).toBeGreaterThan(0);
    });
    it("carries the request id into the order confirmation job without copying the order", async () => {
      const queue = { add: jest.fn(async () => undefined) };
      const { service } = setup("Yod Abyssinia", queue);
      service.orderPlaced(order(), "day74-order-trace");
      await settle();

      expect(queue.add).toHaveBeenCalledWith(
        "order-confirmed",
        { orderId: 4821, requestId: "day74-order-trace" },
        { jobId: "order-confirmed-4821" },
      );
    });

    it("survives even a broken order (no restaurant to find) without throwing", async () => {
      const { service } = setup();
      (service as unknown as { restaurants: { findOne: () => never } }).restaurants = { findOne: () => { throw new Error("no such restaurant"); } };
      await expect(service.confirmOrder(order())).resolves.toBe(false);
    });
  });

  describe("logs never carry a customer's address", () => {
    it("logs ids on success, and not the address", async () => {
      const { service, calls } = setup();
      await service.confirmOrder(order());
      expect(JSON.stringify(calls)).not.toContain("almaz@example.et");
      expect(JSON.stringify(calls.info)).toContain('"userId":2');
    });
    it("masks an address that a provider's error message quotes", async () => {
      const { service, mailer, calls } = setup();
      mailer.send.mockRejectedValueOnce(new Error("550 almaz@example.et: mailbox unavailable"));
      await service.confirmOrder(order());
      const logged = JSON.stringify(calls.error);
      expect(logged).toContain("alm***@example.et");
      expect(logged).not.toContain("almaz@example.et");
    });
  });
});

describe("NotificationsService: order status changes", () => {
  it("enqueues only the order id and transition, with a stable job id", async () => {
    const queue = { add: jest.fn(async () => undefined) };
    const { service } = setup("Yod Abyssinia", queue);
    service.orderStatusChanged(4821, "PREPARING", "ON_THE_WAY");
    await settle();

    expect(queue.add).toHaveBeenCalledWith(
      "order-status-changed",
      { orderId: 4821, from: "PREPARING", to: "ON_THE_WAY" },
      { jobId: "order-status-4821-on_the_way" },
    );
  });

  it("does not block the caller or throw when queue insertion fails", async () => {
    const queue = { add: jest.fn().mockRejectedValue(new Error("redis unavailable")) };
    const { service, calls } = setup("Yod Abyssinia", queue);
    expect(service.orderStatusChanged(4821, "PREPARING", "ON_THE_WAY")).toBeUndefined();
    await settle();
    await settle();
    expect(calls.error.length).toBeGreaterThan(0);
  });

  it("sends the status record to the customer who owns the order", async () => {
    const { service, sent } = setup();
    await expect(service.deliverStatusUpdate(order(), "PREPARING", "ON_THE_WAY")).resolves.toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe("almaz@example.et");
    expect(sent[0]?.subject).toBe("Update for your Addis Eats order #4821");
    expect(sent[0]?.text).toContain("PREPARING to ON_THE_WAY");
    expect(sent[0]?.idempotencyKey).toBe("order-status:4821:ON_THE_WAY");
  });

  it("sends the same transition only once", async () => {
    const { service, mailer } = setup();
    expect(await service.deliverStatusUpdate(order(), "PREPARING", "ON_THE_WAY")).toBe(true);
    expect(await service.deliverStatusUpdate(order(), "PREPARING", "ON_THE_WAY")).toBe(false);
    expect(mailer.send).toHaveBeenCalledTimes(1);
  });

  it("releases the in-process claim when mail fails so a worker retry can send", async () => {
    const { service, mailer } = setup();
    mailer.send.mockRejectedValueOnce(new Error("provider down"));
    await expect(service.deliverStatusUpdate(order(), "PREPARING", "ON_THE_WAY")).rejects.toThrow("provider down");
    await expect(service.deliverStatusUpdate(order(), "PREPARING", "ON_THE_WAY")).resolves.toBe(true);
  });

  it("does not send when the order has no customer owner", async () => {
    const { service, sent } = setup();
    await expect(service.deliverStatusUpdate(order({ customerId: undefined }), "PREPARING", "ON_THE_WAY")).resolves.toBe(false);
    expect(sent).toHaveLength(0);
  });
});


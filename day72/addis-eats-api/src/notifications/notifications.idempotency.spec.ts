import type { JobMarks } from "../queue/job-marks.js";
import { NotificationsService } from "./notifications.service.js";
import { SentLedger } from "./sent-ledger.js";

// The marked criterion of Day 68: a job that runs twice sends ONE email, even across a restart.
class FakeMarks {
  readonly keys = new Set<string>();
  async has(key: string): Promise<boolean> {
    return this.keys.has(key);
  }
  async set(key: string): Promise<void> {
    this.keys.add(key);
  }
}

const logger = { info: () => undefined, warn: () => undefined, error: () => undefined };
const order = {
  id: 7,
  customer: "Almaz",
  customerId: 2,
  area: "Bole",
  status: "PENDING",
  restaurantId: 1,
  paymentMethod: "cash",
  dishes: [{ name: "Doro Wat", priceSantim: 24000 }],
  totalSantim: 24000,
} as never;

function build(marks: FakeMarks | undefined, sent: string[], failFirst = false): NotificationsService {
  let calls = 0;
  const mailer = {
    send: async (message: { idempotencyKey?: string }): Promise<void> => {
      calls += 1;
      if (failFirst && calls === 1) throw new Error("provider unavailable");
      sent.push(message.idempotencyKey ?? "");
    },
  };
  return new NotificationsService(
    logger as never,
    mailer as never,
    { findById: async (id: number) => ({ id, email: "almaz@example.et" }) } as never,
    { findOne: () => ({ id: 1, name: "Bole Kitchen" }) } as never,
    new SentLedger(), // a NEW ledger per service: a restart forgets the in-memory one
    { get: () => undefined } as never,
    undefined,
    marks as unknown as JobMarks,
  );
}

describe("order confirmation, delivered by a job", () => {
  it("sends one email when the same job runs twice in one process", async () => {
    const sent: string[] = [];
    const service = build(new FakeMarks(), sent);
    expect(await service.deliverConfirmation(order)).toBe(true);
    expect(await service.deliverConfirmation(order)).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it("sends one email even after a restart: the Redis mark remembers what the memory forgot", async () => {
    const sent: string[] = [];
    const marks = new FakeMarks();
    expect(await build(marks, sent).deliverConfirmation(order)).toBe(true);
    expect(await build(marks, sent).deliverConfirmation(order)).toBe(false); // a fresh instance, the same marks
    expect(sent).toHaveLength(1);
  });

  it("throws when the send fails (so the queue retries), then sends exactly once", async () => {
    const sent: string[] = [];
    const marks = new FakeMarks();
    const service = build(marks, sent, true);
    await expect(service.deliverConfirmation(order)).rejects.toThrow("provider unavailable");
    expect(marks.keys.size).toBe(0); // nothing is marked done until something was sent
    expect(await service.deliverConfirmation(order)).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it("confirmOrder keeps Day 65's contract: it never rejects, it answers false", async () => {
    const service = build(new FakeMarks(), [], true);
    await expect(service.confirmOrder(order)).resolves.toBe(false);
  });
});

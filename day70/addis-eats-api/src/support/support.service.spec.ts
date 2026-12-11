import "reflect-metadata"; // the query class uses class-transformer decorators: outside Nest, load the metadata polyfill first
import type { EventEmitter2 } from "@nestjs/event-emitter";
import type { AuthenticatedUser } from "../common/auth/auth.types.js";
import { FindSupportMessagesQuery } from "./dto/find-support-messages.query.js";
import { SupportMessageNotFoundError } from "./support.errors.js";
import { InMemorySupportRepository } from "./support.repository.js";
import { SupportService, TriageListener } from "./support.service.js";
import type { TriageOutcome, TriageService } from "./triage.service.js";

const almaz: AuthenticatedUser = { id: 2, email: "almaz@example.et", roles: ["customer"] };
const dawit: AuthenticatedUser = { id: 3, email: "dawit@example.et", roles: ["customer"] };
const staff: AuthenticatedUser = { id: 1, email: "staff@example.et", roles: ["staff"] };

function setup() {
  const repo = new InMemorySupportRepository();
  const emitted: { event: string; payload: unknown }[] = [];
  const events = { emit: (event: string, payload: unknown) => void emitted.push({ event, payload }) } as unknown as EventEmitter2;
  return { repo, emitted, service: new SupportService(repo, events) };
}
const outcome = (over: Partial<TriageOutcome> = {}): TriageOutcome => ({
  status: "CLASSIFIED", category: "PAYMENT", urgency: "HIGH",
  audit: { promptVersion: "abcd1234", model: "fake", sentText: "money twice", inTok: 160, outTok: 18, cached: false, ms: 5 }, ...over,
});

describe("SupportService", () => {
  it("returns AT ONCE as PENDING, with no category yet, and announces the message (the model is called later, off this request)", () => {
    const { service, emitted } = setup();
    const message = service.create({ text: "My food never arrived" }, almaz);
    expect(message).toMatchObject({ id: 1, customerId: 2, text: "My food never arrived", triageStatus: "PENDING" });
    expect(message.category).toBeUndefined();
    expect(emitted).toEqual([{ event: "support.message.created", payload: { messageId: 1, authorEmail: "almaz@example.et" } }]);
  });

  describe("a stranger's message and a missing message are the SAME error", () => {
    it("lets the owner and staff read it", () => {
      const { service } = setup();
      const { id } = service.create({ text: "hello there" }, almaz);
      expect(service.findOne(id, almaz).id).toBe(id);
      expect(service.findOne(id, staff).id).toBe(id);
    });
    it("refuses another customer exactly as it refuses a message that does not exist", () => {
      const { service } = setup();
      const { id } = service.create({ text: "hello there" }, almaz);
      expect(() => service.findOne(id, dawit)).toThrow(SupportMessageNotFoundError);
      expect(() => service.findOne(999, dawit)).toThrow(SupportMessageNotFoundError);
    });
  });

  it("filters the COLLECTION too: a customer lists only their own, staff list everything, newest first", () => {
    const { service } = setup();
    service.create({ text: "first one" }, almaz);
    service.create({ text: "second one" }, dawit);
    service.create({ text: "third one" }, almaz);
    expect(service.findAll(new FindSupportMessagesQuery(), almaz).items.map((m) => m.id)).toEqual([3, 1]);
    expect(service.findAll(new FindSupportMessagesQuery(), dawit).items.map((m) => m.id)).toEqual([2]);
    const all = service.findAll(new FindSupportMessagesQuery(), staff);
    expect(all.items.map((m) => m.id)).toEqual([3, 2, 1]);
    expect(all.total).toBe(3);
  });

  it("gives staff a queue they can filter by category and urgency", async () => {
    const { service, repo } = setup();
    for (const [id, category, urgency] of [[1, "PAYMENT", "HIGH"], [2, "ACCOUNT", "LOW"], [3, "PAYMENT", "LOW"]] as const) {
      service.create({ text: "message " + id }, almaz);
      repo.save({ ...repo.byId(id)!, triageStatus: "CLASSIFIED", category, urgency });
    }
    const query = Object.assign(new FindSupportMessagesQuery(), { category: "PAYMENT", urgency: "HIGH" });
    expect(service.findAll(query, staff).items.map((m) => m.id)).toEqual([1]);
  });

  it("shows the audit block (what was sent, what came back) to staff only", () => {
    const { service, repo } = setup();
    const { id } = service.create({ text: "hello there" }, almaz);
    repo.save({ ...repo.byId(id)!, triageStatus: "CLASSIFIED", category: "OTHER", urgency: "LOW", triage: outcome().audit });
    expect(service.findOne(id, staff).triage).toBeDefined();
    const seenByOwner = service.findOne(id, almaz);
    expect(seenByOwner.triage).toBeUndefined();
    expect(seenByOwner.category).toBe("OTHER"); // the category is not a secret; the machinery is not for customers
  });
});

describe("TriageListener (today in-process; Day 68 replaces it with a queue worker)", () => {
  it("classifies the message, strips the author's own name, and stores the result and its audit trail", async () => {
    const { service, repo } = setup();
    const { id } = service.create({ text: "My food never arrived" }, almaz);
    const classify = jest.fn(async () => outcome());
    await new TriageListener(repo, { classify } as unknown as TriageService).onCreated({ messageId: id, authorEmail: "almaz.bekele@example.et" });
    expect(classify).toHaveBeenCalledWith("My food never arrived", ["almaz", "bekele"]);
    expect(repo.byId(id)).toMatchObject({ triageStatus: "CLASSIFIED", category: "PAYMENT", urgency: "HIGH", triage: { promptVersion: "abcd1234" } });
  });
  it("stores a fallback just the same: the message is triaged by a human, not lost", async () => {
    const { service, repo } = setup();
    const { id } = service.create({ text: "hello there" }, almaz);
    await new TriageListener(repo, { classify: async () => outcome({ status: "FALLBACK", category: "OTHER", urgency: "LOW" }) } as unknown as TriageService).onCreated({ messageId: id, authorEmail: "a@example.et" });
    expect(repo.byId(id)).toMatchObject({ triageStatus: "FALLBACK", category: "OTHER", urgency: "LOW" });
  });
  it("ignores a message that no longer exists", async () => {
    const { repo } = setup();
    const classify = jest.fn();
    await new TriageListener(repo, { classify } as unknown as TriageService).onCreated({ messageId: 99, authorEmail: "a@example.et" });
    expect(classify).not.toHaveBeenCalled();
  });
});

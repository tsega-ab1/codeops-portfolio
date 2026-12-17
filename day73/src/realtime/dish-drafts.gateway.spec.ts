import { WsException } from "@nestjs/websockets";
import type { Socket } from "socket.io";
import { AiBudgetExceededError, AiProviderError } from "../common/ai/ai.service.js";
import type { AiService, CompletionInput } from "../common/ai/ai.service.js";
import { MenuPolicy } from "../common/policies/menu.policy.js";
import { DishNotFoundError } from "../dishes/dish.errors.js";
import type { DishesService } from "../dishes/dishes.service.js";
import type { RestaurantsService } from "../restaurants/restaurants.service.js";
import { DraftDishDto } from "./dto/draft-dish.dto.js";
import { MAX_DRAFT_CHARS } from "./draft-events.js";
import { DishDraftsGateway } from "./dish-drafts.gateway.js";
import type { SocketUser, WsAuthService } from "./ws-auth.service.js";

const dishesById: Record<number, { id: number; name: string; restaurantId: number; priceSantim: number }> = {
  1: { id: 1, name: "Doro Wat", restaurantId: 1, priceSantim: 32000 },
  3: { id: 3, name: "Kitfo", restaurantId: 2, priceSantim: 41000 },
};
const dishes = { findOne: (id: number) => { const d = dishesById[id]; if (!d) throw new DishNotFoundError(id); return d; } } as unknown as DishesService;
const restaurants = { findOne: (id: number) => ({ id, name: id === 1 ? "Yod Abyssinia" : "Kategna" }) } as unknown as RestaurantsService;
const future = () => Date.now() + 900_000;
const user = (over: Partial<SocketUser> = {}): SocketUser => ({ id: 5, email: "abyssinia@example.et", roles: ["restaurant"], restaurantId: 1, expiresAt: future(), ...over });

function ai(pieces: string[] | ((i: CompletionInput, signal?: AbortSignal) => AsyncIterable<string>)) {
  const calls: CompletionInput[] = [];
  const service = {
    complete: async () => ({ text: "", promptTokens: 0, completionTokens: 0 }),
    stream: (input: CompletionInput, signal?: AbortSignal) => {
      calls.push(input);
      if (typeof pieces === "function") return pieces(input, signal);
      return (async function* () { for (const p of pieces) { await new Promise((r) => setTimeout(r, 1)); yield p; } })();
    },
  } as unknown as AiService;
  return { service, calls };
}

async function connect(streamer: AiService, who: SocketUser | null) {
  const gateway = new DishDraftsGateway({ fromHandshake: async () => who } as unknown as WsAuthService, dishes, restaurants, new MenuPolicy(), streamer);
  const emitted: { event: string; payload: unknown }[] = [];
  const client = { id: "s1", data: {}, connected: true, handshake: { auth: {} }, emit: (event: string, payload: unknown) => void emitted.push({ event, payload }), disconnect: jest.fn() } as unknown as Socket;
  await gateway.handleConnection(client);
  return { gateway, client, emitted };
}
const draftOf = (id: number) => Object.assign(new DraftDishDto(), { dishId: id });
const settle = async (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const errorOf = async (promise: Promise<unknown>): Promise<unknown> => { try { await promise; } catch (e) { expect(e).toBeInstanceOf(WsException); return (e as WsException).getError(); } throw new Error("expected a WsException"); };

afterEach(() => { delete process.env["AI_DRAFTS_PER_HOUR"]; });

describe("DishDraftsGateway: a draft streams to the person who asked", () => {
  it("acknowledges at once, then streams the pieces and a TERMINAL done event, to that one client", async () => {
    const { service } = ai(["Doro ", "Wat ", "draft"]);
    const { gateway, client, emitted } = await connect(service, user());
    expect(await gateway.draft(client, draftOf(1))).toEqual({ status: "drafting", dishId: 1 });
    await settle();
    expect(emitted.map((e) => e.event)).toEqual(["dish.description.chunk", "dish.description.chunk", "dish.description.chunk", "dish.description.done"]);
    expect(emitted.filter((e) => e.event === "dish.description.chunk").map((e) => (e.payload as { piece: string }).piece).join("")).toBe("Doro Wat draft");
    expect(emitted[3]!.payload).toEqual({ dishId: 1 });
  });

  it("gives the model only public facts, as data on one line each: no price, no customer, no instruction from the dish name", async () => {
    const { service, calls } = ai(["x"]);
    const { gateway, client } = await connect(service, user());
    await gateway.draft(client, draftOf(1));
    await settle();
    expect(calls[0]).toMatchObject({ user: "Dish: Doro Wat\nRestaurant: Yod Abyssinia", maxTokens: 200, temperature: 0.7 });
    expect(calls[0]!.system).toContain("Do not invent ingredients");
    expect(JSON.stringify(calls[0])).not.toContain("32000");
  });

  describe("who may ask (a menu is public, so a refusal is FORBIDDEN and not NOT_FOUND)", () => {
    it("lets staff draft for any restaurant", async () => {
      const { gateway, client } = await connect(ai(["x"]).service, user({ id: 1, roles: ["staff"], restaurantId: undefined }));
      await expect(gateway.draft(client, draftOf(3))).resolves.toEqual({ status: "drafting", dishId: 3 });
    });
    it("refuses a restaurant user on another restaurant's dish, and never calls the model", async () => {
      const { service, calls } = ai(["x"]);
      const { gateway, client } = await connect(service, user());
      expect(await errorOf(gateway.draft(client, draftOf(3)))).toMatchObject({ status: "error", code: "FORBIDDEN" });
      expect(calls).toHaveLength(0);
    });
    it("refuses a customer", async () => {
      const { gateway, client } = await connect(ai(["x"]).service, user({ roles: ["customer"], restaurantId: undefined }));
      expect(await errorOf(gateway.draft(client, draftOf(1)))).toMatchObject({ code: "FORBIDDEN" });
    });
    it("says NOT_FOUND for a dish that does not exist", async () => {
      const { gateway, client } = await connect(ai(["x"]).service, user());
      expect(await errorOf(gateway.draft(client, draftOf(999)))).toMatchObject({ code: "NOT_FOUND" });
    });
    it("refuses a socket that never authenticated, and one whose token has expired", async () => {
      const unauthenticated = await connect(ai(["x"]).service, null);
      expect(unauthenticated.client.disconnect).toHaveBeenCalledWith(true);
      expect(await errorOf(unauthenticated.gateway.draft(unauthenticated.client, draftOf(1)))).toMatchObject({ code: "UNAUTHENTICATED" });
      const expired = await connect(ai(["x"]).service, user({ expiresAt: Date.now() - 1 }));
      expect(await errorOf(expired.gateway.draft(expired.client, draftOf(1)))).toMatchObject({ code: "UNAUTHENTICATED" });
    });
  });

  describe("every draft is a metered call, and a socket is not covered by the HTTP rate limiter", () => {
    it("allows one draft at a time on a connection", async () => {
      const slow = ai(async function* () { await new Promise((r) => setTimeout(r, 80)); yield "x"; });
      const { gateway, client } = await connect(slow.service, user());
      await gateway.draft(client, draftOf(1));
      expect(await errorOf(gateway.draft(client, draftOf(1)))).toMatchObject({ code: "RATE_LIMITED" });
      await settle(150);
      await expect(gateway.draft(client, draftOf(1))).resolves.toBeDefined(); // the first one finished
    });
    it("allows a limited number of drafts an hour per user, across connections", async () => {
      process.env["AI_DRAFTS_PER_HOUR"] = "2";
      const { service } = ai(["x"]);
      const gateway = new DishDraftsGateway({ fromHandshake: async () => user() } as unknown as WsAuthService, dishes, restaurants, new MenuPolicy(), service);
      const open = async () => { const c = { id: "s", data: {}, connected: true, handshake: { auth: {} }, emit: () => undefined, disconnect: jest.fn() } as unknown as Socket; await gateway.handleConnection(c); return c; };
      for (let i = 0; i < 2; i++) { await gateway.draft(await open(), draftOf(1)); await settle(20); }
      expect(await errorOf(gateway.draft(await open(), draftOf(1)))).toMatchObject({ code: "RATE_LIMITED" });
    });
  });

  describe("a stream can stop halfway: the client is always told, and must discard an incomplete draft", () => {
    it("sends a failed event (and no done) when the provider fails mid-stream", async () => {
      const broken = ai(async function* () { yield "half a desc"; throw new AiProviderError(503); });
      const { gateway, client, emitted } = await connect(broken.service, user());
      await gateway.draft(client, draftOf(1));
      await settle();
      expect(emitted.map((e) => e.event)).toEqual(["dish.description.chunk", "dish.description.failed"]);
      expect(emitted[1]!.payload).toEqual({ dishId: 1, reason: "provider" });
    });
    it("says why when the budget is spent", async () => {
      const over = ai(async function* () { throw new AiBudgetExceededError(); });
      const { gateway, client, emitted } = await connect(over.service, user());
      await gateway.draft(client, draftOf(1));
      await settle();
      expect(emitted).toEqual([{ event: "dish.description.failed", payload: { dishId: 1, reason: "budget" } }]);
    });
    it("stops a draft that runs past the length cap, with a failed event", async () => {
      const long = ai(async function* () { for (let i = 0; i < 100; i++) yield "x".repeat(50); });
      const { gateway, client, emitted } = await connect(long.service, user());
      await gateway.draft(client, draftOf(1));
      await settle();
      const last = emitted[emitted.length - 1]!;
      expect(last).toEqual({ event: "dish.description.failed", payload: { dishId: 1, reason: "too_long" } });
      expect(emitted.filter((e) => e.event === "dish.description.chunk").length * 50).toBeLessThanOrEqual(MAX_DRAFT_CHARS);
    });
    it("stops generating when the client disconnects: every token after that is money for nobody", async () => {
      let produced = 0;
      const endless = ai(async function* (_i, signal) { while (!signal?.aborted) { produced++; await new Promise((r) => setTimeout(r, 5)); yield "w "; } });
      const { gateway, client, emitted } = await connect(endless.service, user());
      await gateway.draft(client, draftOf(1));
      await settle(40);
      gateway.handleDisconnect(client);
      (client as unknown as { connected: boolean }).connected = false;
      const atDisconnect = produced;
      await settle(80);
      expect(produced).toBeLessThanOrEqual(atDisconnect + 1);
      expect(emitted.some((e) => e.event === "dish.description.done")).toBe(false);
    });
  });
});

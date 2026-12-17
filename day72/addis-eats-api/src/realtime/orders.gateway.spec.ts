import { WsException } from "@nestjs/websockets";
import type { Socket } from "socket.io";
import { OrderPolicy } from "../common/policies/order.policy.js";
import { OrderNotFoundError } from "../orders/order.errors.js";
import type { Order } from "../orders/order.types.js";
import type { OrdersService } from "../orders/orders.service.js";
import { WatchOrderDto } from "./dto/watch-order.dto.js";
import { AUTH_EXPIRED_EVENT, DISH_EVENTS, MAX_WATCHED_ORDERS } from "./events.js";
import { OrdersGateway, wsValidationPipe } from "./orders.gateway.js";
import type { SocketUser, WsAuthService } from "./ws-auth.service.js";

// ---- fakes: the gateway is an ordinary class, so no server and no socket.io are needed
const emitted: { rooms: string[]; event: string; payload: unknown }[] = [];
const fakeServer = {
  to(room: string) {
    const chain = { rooms: [room], to(next: string) { chain.rooms.push(next); return chain; }, emit(event: string, payload: unknown) { emitted.push({ rooms: [...chain.rooms], event, payload }); return true; } };
    return chain;
  },
};

const order = (over: Partial<Order> = {}): Order => ({
  id: 1, customer: "Almaz Bekele", customerId: 2, courierId: 4, area: "Bole", status: "PENDING", restaurantId: 1, paymentMethod: "CASH", dishes: [], totalSantim: 100, ...over,
});
const store = new Map<number, Order>();
const orders = { find: (id: number) => { const found = store.get(id); if (!found) throw new OrderNotFoundError(id); return found; } } as unknown as OrdersService;

const future = () => Date.now() + 15 * 60_000;
const user = (over: Partial<SocketUser> = {}): SocketUser => ({ id: 2, email: "almaz@example.et", roles: ["customer"], expiresAt: future(), ...over });

function setup(authResult: SocketUser | null) {
  const auth = { fromHandshake: async () => authResult } as unknown as WsAuthService;
  const gateway = new OrdersGateway(auth, orders, new OrderPolicy());
  (gateway as unknown as { server: unknown }).server = fakeServer;
  return gateway;
}
function client(): Socket & { joined: Set<string> } {
  const joined = new Set<string>();
  return {
    id: "sock-1", data: {}, joined, handshake: { auth: {} },
    join: jest.fn(async (room: string) => void joined.add(room)),
    leave: jest.fn(async (room: string) => void joined.delete(room)),
    disconnect: jest.fn(), emit: jest.fn(),
  } as unknown as Socket & { joined: Set<string> };
}
const errorOf = async (promise: Promise<unknown>): Promise<unknown> => {
  try { await promise; } catch (e) { expect(e).toBeInstanceOf(WsException); return (e as WsException).getError(); }
  throw new Error("expected a WsException");
};

beforeEach(() => {
  emitted.length = 0;
  store.clear();
  store.set(1, order({ id: 1, customerId: 2, courierId: 4 })); // Almaz's, assigned to Kebede
  store.set(2, order({ id: 2, customerId: 3, courierId: undefined })); // Dawit's
});

describe("OrdersGateway: connecting", () => {
  it("disconnects a socket with no valid token, at once, and joins it to nothing", async () => {
    const c = client();
    await setup(null).handleConnection(c);
    expect(c.disconnect).toHaveBeenCalledWith(true); // true: close the transport too
    expect(c.joined.size).toBe(0);
    expect((c.data as { user?: unknown }).user).toBeUndefined();
  });
  it("puts the user on client.data and in their own user room, and nowhere else", async () => {
    const c = client();
    await setup(user()).handleConnection(c);
    expect(c.disconnect).not.toHaveBeenCalled();
    expect((c.data as { user: { id: number } }).user.id).toBe(2);
    expect([...c.joined]).toEqual(["user:2"]);
  });
  it("puts a restaurant user in its restaurant's room too", async () => {
    const c = client();
    await setup(user({ id: 5, roles: ["restaurant"], restaurantId: 1 })).handleConnection(c);
    expect([...c.joined].sort()).toEqual(["restaurant:1", "user:5"]);
  });
  it("does NOT put a customer in a restaurant room, even if their token carries a restaurantId", async () => {
    const c = client();
    await setup(user({ roles: ["customer"], restaurantId: 1 })).handleConnection(c);
    expect([...c.joined]).toEqual(["user:2"]);
  });
  it("never joins an order room on connect (a customer may have two hundred past orders)", async () => {
    const c = client();
    await setup(user({ roles: ["staff"] })).handleConnection(c);
    expect([...c.joined].some((r) => r.startsWith("order:"))).toBe(false);
  });

  describe("a socket never outlives its token", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());
    it("tells the client and closes the socket when the token expires", async () => {
      const c = client();
      await setup(user({ expiresAt: Date.now() + 1000 })).handleConnection(c);
      jest.advanceTimersByTime(999);
      expect(c.disconnect).not.toHaveBeenCalled();
      jest.advanceTimersByTime(2);
      expect(c.emit).toHaveBeenCalledWith(AUTH_EXPIRED_EVENT, expect.objectContaining({ code: "UNAUTHENTICATED" }));
      expect(c.disconnect).toHaveBeenCalledWith(true);
    });
    it("stops the timer when the client disconnects first", async () => {
      const gateway = setup(user({ expiresAt: Date.now() + 1000 }));
      const c = client();
      await gateway.handleConnection(c);
      gateway.handleDisconnect(c);
      jest.advanceTimersByTime(5000);
      expect(c.disconnect).not.toHaveBeenCalled();
    });
  });
});

describe("OrdersGateway: watchOrder (a room name is not a permission)", () => {
  const connected = async (u: SocketUser) => { const gateway = setup(u); const c = client(); await gateway.handleConnection(c); return { gateway, c }; };

  it("lets a customer watch their own order, and acknowledges it", async () => {
    const { gateway, c } = await connected(user());
    expect(await gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 }))).toEqual({ status: "watching", orderId: 1 });
    expect(c.joined.has("order:1")).toBe(true);
  });
  it("lets the assigned courier, and staff, watch it", async () => {
    for (const u of [user({ id: 4, roles: ["courier"] }), user({ id: 1, roles: ["staff"] })]) {
      const { gateway, c } = await connected(u);
      await gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 }));
      expect(c.joined.has("order:1")).toBe(true);
    }
  });

  describe("what is refused", () => {
    it("refuses a stranger's order with NOT_FOUND, and does not join the room", async () => {
      const { gateway, c } = await connected(user({ id: 3 }));
      const error = await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 })));
      expect(error).toEqual({ status: "error", code: "NOT_FOUND", message: "Order not found" });
      expect(c.joined.has("order:1")).toBe(false);
    });
    it("answers a stranger's order and a MISSING order with the IDENTICAL error (existence is a secret)", async () => {
      const { gateway, c } = await connected(user({ id: 3 }));
      const stranger = await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 })));
      const missing = await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 9999 })));
      expect(stranger).toEqual(missing);
    });
    it("refuses the restaurant role (it has no rights over orders yet), and an unassigned courier", async () => {
      for (const u of [user({ id: 5, roles: ["restaurant"], restaurantId: 1 }), user({ id: 7, roles: ["courier"] })]) {
        const { gateway, c } = await connected(u);
        expect(await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 })))).toMatchObject({ code: "NOT_FOUND" });
      }
    });
    it("refuses a message that arrives before the connection was authenticated", async () => {
      const gateway = setup(user());
      const c = client(); // handleConnection never ran
      expect(await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 })))).toMatchObject({ code: "UNAUTHENTICATED" });
    });
    it("refuses a message on a socket whose token has expired, and closes it", async () => {
      const { gateway, c } = await connected(user({ expiresAt: Date.now() - 1 }));
      expect(await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 })))).toMatchObject({ code: "UNAUTHENTICATED" });
      expect(c.disconnect).toHaveBeenCalledWith(true);
    });
    it(`refuses a ${MAX_WATCHED_ORDERS + 1}th watched order, but lets an already-watched one be watched again`, async () => {
      for (let id = 100; id < 100 + MAX_WATCHED_ORDERS + 1; id++) store.set(id, order({ id }));
      const { gateway, c } = await connected(user({ roles: ["staff"] }));
      for (let id = 100; id < 100 + MAX_WATCHED_ORDERS; id++) await gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: id }));
      expect(await errorOf(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 100 + MAX_WATCHED_ORDERS })))).toMatchObject({ code: "TOO_MANY_WATCHES" });
      await expect(gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 100 }))).resolves.toBeDefined();
    });
  });

  it("unwatchOrder leaves the room and frees the slot", async () => {
    const { gateway, c } = await connected(user());
    await gateway.watchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 }));
    expect(await gateway.unwatchOrder(c, Object.assign(new WatchOrderDto(), { orderId: 1 }))).toEqual({ status: "unwatched", orderId: 1 });
    expect(c.joined.has("order:1")).toBe(false);
  });
});

describe("OrdersGateway: messages are validated here (the global pipe does not reach a gateway)", () => {
  const pipe = wsValidationPipe();
  const run = (value: unknown) => pipe.transform(value, { type: "body", metatype: WatchOrderDto });
  it("accepts a whole positive number", async () => expect(await run({ orderId: 5 })).toMatchObject({ orderId: 5 }));
  it.each([[{ orderId: "5" }], [{ orderId: 0 }], [{ orderId: -3 }], [{ orderId: 1.5 }], [{}], [{ orderId: 1, admin: true }], [{ orderId: null }]])("refuses %j with INVALID_REQUEST, and never echoes the input", async (value) => {
    const error = await errorOf(Promise.resolve(run(value)));
    expect(error).toEqual({ status: "error", code: "INVALID_REQUEST", message: "Invalid message" });
  });
});

describe("OrdersGateway: events out (the service said what happened; the gateway decides who hears it)", () => {
  it("sends a status change to the watchers, the customer's devices and the courier's devices: and only the minimum", () => {
    setup(user()).onStatusChanged({ order: order({ id: 7, status: "ON_THE_WAY", customerId: 2, courierId: 4 }), from: "PREPARING" });
    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.rooms).toEqual(["order:7", "user:2", "user:4"]);
    expect(emitted[0]!.event).toBe("order.status");
    const payload = emitted[0]!.payload as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(["at", "orderId", "status"]); // an id and a fact, not the order
    expect(payload).toMatchObject({ orderId: 7, status: "ON_THE_WAY" });
    expect(new Date(String(payload["at"])).toISOString()).toBe(payload["at"]);
  });
  it("never names a room for a missing customer or courier", () => {
    setup(user()).onStatusChanged({ order: order({ id: 8, customerId: undefined, courierId: undefined }), from: "PREPARING" });
    expect(emitted[0]!.rooms).toEqual(["order:8"]);
  });
  it("sends a cancellation to the same audience", () => {
    setup(user()).onCancelled({ order: order({ id: 9, customerId: 3, courierId: undefined }) });
    expect(emitted[0]).toMatchObject({ rooms: ["order:9", "user:3"], event: "order.cancelled" });
    expect(Object.keys(emitted[0]!.payload as object).sort()).toEqual(["at", "orderId"]);
  });
  it("never broadcasts to everyone: every emit names at least one room", () => {
    const gateway = setup(user());
    gateway.onStatusChanged({ order: order(), from: "PENDING" });
    gateway.onCancelled({ order: order() });
    expect(emitted.every((e) => e.rooms.length > 0)).toBe(true);
  });
});

describe("OrdersGateway: restaurant menu events", () => {
  it("pushes a dish update to the owning restaurant room only", () => {
    const gateway = setup(user());
    gateway.onDishUpdated({ dishId: 3, restaurantId: 2, priceSantim: 29100 });

    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({
      rooms: ["restaurant:2"],
      event: DISH_EVENTS.updated,
      payload: { dishId: 3, priceSantim: 29100 },
    });
    expect(emitted[0]?.payload).toHaveProperty("at");
  });
});


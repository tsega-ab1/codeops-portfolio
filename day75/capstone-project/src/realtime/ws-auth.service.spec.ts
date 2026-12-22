import type { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import type { Socket } from "socket.io";
import { WsAuthService } from "./ws-auth.service.js";

const SECRET = "access-secret-access-secret-access-secret";
const jwt = new JwtService({});
const service = new WsAuthService(jwt, { getOrThrow: () => SECRET } as unknown as ConfigService);
const socketWith = (auth: unknown): Socket => ({ handshake: { auth } }) as unknown as Socket;
const sign = (payload: object, options: object = {}, secret = SECRET) => jwt.signAsync(payload, { secret, expiresIn: 900, ...options });
const claims = { sub: "2", email: "almaz@example.et", roles: ["customer"] };

describe("WsAuthService.fromHandshake", () => {
  it("verifies the Day 61 access token from the handshake payload, and knows when it expires", async () => {
    const user = await service.fromHandshake(socketWith({ token: await sign(claims) }));
    expect(user).toMatchObject({ id: 2, email: "almaz@example.et", roles: ["customer"] });
    expect(user!.expiresAt).toBeGreaterThan(Date.now() + 800_000);
    expect(user!.expiresAt).toBeLessThanOrEqual(Date.now() + 900_000);
  });
  it("carries the restaurantId of a restaurant user", async () => {
    const user = await service.fromHandshake(socketWith({ token: await sign({ ...claims, sub: "5", roles: ["restaurant"], restaurantId: 1 }) }));
    expect(user?.restaurantId).toBe(1);
  });

  describe("what is refused", () => {
    it("refuses no token, an empty token, and a token that is not a string", async () => {
      for (const auth of [undefined, {}, { token: "" }, { token: 12345 }, { token: null }, { token: { a: 1 } }]) {
        expect(await service.fromHandshake(socketWith(auth))).toBeNull();
      }
    });
    it("refuses garbage", async () => expect(await service.fromHandshake(socketWith({ token: "not.a.jwt" }))).toBeNull());
    it("refuses a token signed with another secret (a forgery, or a REFRESH token, which has its own secret)", async () => {
      expect(await service.fromHandshake(socketWith({ token: await sign(claims, {}, "some-other-secret-some-other-secret-1234") }))).toBeNull();
    });
    it("refuses an expired token", async () => {
      expect(await service.fromHandshake(socketWith({ token: await sign(claims, { expiresIn: -60 }) }))).toBeNull();
    });
    it("refuses a token with the wrong algorithm, because the algorithm is pinned", async () => {
      expect(await service.fromHandshake(socketWith({ token: await sign(claims, { algorithm: "HS512" }) }))).toBeNull();
    });
    it('refuses an unsigned token ("alg": "none")', async () => {
      const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
      const unsigned = `${b64({ alg: "none", typ: "JWT" })}.${b64({ ...claims, exp: Math.floor(Date.now() / 1000) + 900 })}.`;
      expect(await service.fromHandshake(socketWith({ token: unsigned }))).toBeNull();
    });
    it("refuses a validly signed token with no usable subject or roles", async () => {
      expect(await service.fromHandshake(socketWith({ token: await sign({ ...claims, sub: "abc" }) }))).toBeNull();
      expect(await service.fromHandshake(socketWith({ token: await sign({ sub: "2", email: "a@example.et" }) }))).toBeNull();
    });
  });
});

import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import type { Socket } from "socket.io";
import type { AuthenticatedUser, Role } from "../common/auth/auth.types.js";

export interface SocketUser extends AuthenticatedUser {
  expiresAt: number; // ms since the epoch: the moment the token this socket came in with expires
}

interface Claims {
  sub: string;
  email: string;
  roles: Role[];
  restaurantId?: number;
  exp: number;
}

@Injectable()
export class WsAuthService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  // The client sends the access token in the handshake AUTH PAYLOAD:   io(url, { auth: { token } })
  // NOT in the query string: that ends up in access logs, proxy logs and browser history (Day 61's point about tokens in URLs).
  // It is the identical Day 61 access token, verified identically: same secret, algorithm pinned. A refresh token has a different
  // secret, so it fails here too. Returns null for anything wrong: missing, malformed, forged, expired.
  async fromHandshake(client: Socket): Promise<SocketUser | null> {
    const token = (client.handshake.auth as { token?: unknown } | undefined)?.token;
    if (typeof token !== "string" || token === "") return null;

    try {
      const claims = await this.jwt.verifyAsync<Claims>(token, {
        secret: this.config.getOrThrow<string>("JWT_ACCESS_SECRET"),
        algorithms: ["HS256"],
      });
      const id = Number(claims.sub);
      if (!Number.isInteger(id) || !Array.isArray(claims.roles) || typeof claims.exp !== "number") return null;
      return {
        id,
        email: claims.email,
        roles: claims.roles,
        ...(claims.restaurantId !== undefined ? { restaurantId: claims.restaurantId } : {}),
        expiresAt: claims.exp * 1000,
      };
    } catch {
      return null; // expired, forged, or malformed: the caller does not learn which
    }
  }
}

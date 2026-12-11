import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import { Inject, Logger, UsePipes } from "@nestjs/common";
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from "@nestjs/websockets";
import type { Socket } from "socket.io";
import { AI, AiError } from "../common/ai/ai.service.js";
import type { AiService } from "../common/ai/ai.service.js";
import { loadPrompt } from "../common/ai/prompt-loader.js";
import type { AuthenticatedUser } from "../common/auth/auth.types.js";
import { MenuPolicy } from "../common/policies/menu.policy.js";
import { corsOrigins } from "../config/security.config.js";
import { numberFrom } from "../common/ai/ai.config.js";
import { DishNotFoundError } from "../dishes/dish.errors.js";
import type { Dish } from "../dishes/dish.types.js";
import { DishesService } from "../dishes/dishes.service.js";
import { RestaurantsService } from "../restaurants/restaurants.service.js";
import { DraftDishDto } from "./dto/draft-dish.dto.js";
import { DRAFT_EVENTS, DRAFT_MESSAGES, MAX_DRAFT_CHARS } from "./draft-events.js";
import type { DraftChunkEvent, DraftDoneEvent, DraftFailedEvent } from "./draft-events.js";
import { AUTH_EXPIRED_EVENT } from "./events.js";
import { isAllowedOrigin } from "./origin.js";
import { wsError, wsValidationPipe } from "./orders.gateway.js";
import { WsAuthService } from "./ws-auth.service.js";

const MAX_TIMER_MS = 2 ** 31 - 1;
const HOUR_MS = 60 * 60_000;

interface DraftData {
  user?: AuthenticatedUser;
  expiresAt?: number;
  expiryTimer?: NodeJS.Timeout;
  drafting?: boolean;
  abort?: AbortController;
}

// A model answers a token at a time, and this is where those tokens go. The total time is the same as a blocking call; the PERCEIVED
// time is not: words appearing after 300 ms feel responsive, a blank screen for four seconds feels broken.
@UsePipes(wsValidationPipe())
@WebSocketGateway({
  namespace: "/dishes",
  cors: { origin: (origin: string, callback: (error: Error | null, allow?: boolean) => void) => callback(null, isAllowedOrigin(origin, undefined, corsOrigins())), credentials: false },
  allowRequest: (req: IncomingMessage, callback: (error: string | null | undefined, success: boolean) => void) =>
    callback(null, isAllowedOrigin(req.headers.origin, req.headers.host, corsOrigins())),
  maxHttpBufferSize: 16 * 1024,
})
export class DishDraftsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger("DishDrafts");
  private readonly prompt = loadPrompt(join(__dirname, "..", "dishes", "prompts"), "dish-description.system.md");
  private readonly spent = new Map<number, number[]>(); // user id -> when they started their recent drafts

  constructor(
    private readonly auth: WsAuthService,
    private readonly dishes: DishesService,
    private readonly restaurants: RestaurantsService,
    private readonly policy: MenuPolicy,
    @Inject(AI) private readonly ai: AiService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const authenticated = await this.auth.fromHandshake(client); // the same Day 61 token, the same check as /orders
    if (!authenticated) {
      this.logger.warn(`refused socket=${client.id}: no valid token`);
      client.disconnect(true);
      return;
    }
    const { expiresAt, ...user } = authenticated;
    const data = client.data as DraftData;
    data.user = user;
    data.expiresAt = expiresAt;
    const timer = setTimeout(() => {
      client.emit(AUTH_EXPIRED_EVENT, { status: "error", code: "UNAUTHENTICATED", message: "The access token has expired: refresh it and reconnect" });
      client.disconnect(true);
    }, Math.min(Math.max(0, expiresAt - Date.now()), MAX_TIMER_MS));
    timer.unref();
    data.expiryTimer = timer;
    this.logger.log(`connected user=${user.id} socket=${client.id}`);
  }

  handleDisconnect(client: Socket): void {
    const data = client.data as DraftData;
    clearTimeout(data.expiryTimer);
    data.abort?.abort(); // the person left: stop generating. Every token after this point is money for nobody.
    this.logger.log(`disconnected socket=${client.id}`);
  }

  // Acknowledges at once; the draft then arrives as events. The ack is { status: "drafting" }: do not return { event, data } (Nest would emit it).
  @SubscribeMessage(DRAFT_MESSAGES.draftDescription)
  async draft(@ConnectedSocket() client: Socket, @MessageBody() body: DraftDishDto): Promise<{ status: "drafting"; dishId: number }> {
    const data = client.data as DraftData;
    const user = data.user;
    if (!user || data.expiresAt === undefined) throw wsError("UNAUTHENTICATED", "Not authenticated");
    if (Date.now() >= data.expiresAt) {
      client.disconnect(true);
      throw wsError("UNAUTHENTICATED", "The access token has expired: refresh it and reconnect");
    }

    let dish: Dish;
    try {
      dish = this.dishes.findOne(body.dishId);
    } catch (error) {
      if (error instanceof DishNotFoundError) throw wsError("NOT_FOUND", "Dish not found");
      throw error;
    }
    // A menu is public, so nothing is hidden: a refusal here is FORBIDDEN, not NOT_FOUND (Day 62's rule, applied the other way)
    if (!this.policy.canManage(user, dish.restaurantId)) throw wsError("FORBIDDEN", "You may only draft descriptions for your own restaurant's dishes");
    if (data.drafting) throw wsError("RATE_LIMITED", "A draft is already being written on this connection");
    this.spend(user.id); // the HTTP rate limiter does not reach a socket, and every draft is a metered model call

    const restaurant = this.restaurants.findOne(dish.restaurantId);
    const controller = new AbortController();
    data.drafting = true;
    data.abort = controller;
    void this.run(client, dish, restaurant.name, controller).finally(() => {
      data.drafting = false;
      data.abort = undefined;
    });
    return { status: "drafting", dishId: dish.id };
  }

  private async run(client: Socket, dish: Dish, restaurantName: string, controller: AbortController): Promise<void> {
    const failed = (reason: DraftFailedEvent["reason"]): void => {
      client.emit(DRAFT_EVENTS.failed, { dishId: dish.id, reason } satisfies DraftFailedEvent);
    };
    let length = 0;
    try {
      // public information only (a dish name and a restaurant name), as data on one line each
      const user = `Dish: ${oneLine(dish.name)}\nRestaurant: ${oneLine(restaurantName)}`;
      for await (const piece of this.ai.stream({ system: this.prompt.text, user, maxTokens: 200, temperature: 0.7 }, controller.signal)) {
        if (controller.signal.aborted || !client.connected) {
          controller.abort();
          return; // nobody is listening: no terminal event to send
        }
        length += piece.length;
        if (length > MAX_DRAFT_CHARS) {
          controller.abort();
          return failed("too_long");
        }
        client.emit(DRAFT_EVENTS.chunk, { dishId: dish.id, piece } satisfies DraftChunkEvent);
      }
      if (controller.signal.aborted || !client.connected) return;
      client.emit(DRAFT_EVENTS.done, { dishId: dish.id } satisfies DraftDoneEvent); // a TERMINAL event: without it the client must discard the draft
    } catch (error) {
      const reason = error instanceof AiError ? error.reason : "error";
      this.logger.warn(`draft failed dish=${dish.id} reason=${reason}`);
      failed(reason);
    }
  }

  private spend(userId: number): void {
    const limit = numberFrom(process.env["AI_DRAFTS_PER_HOUR"], 10);
    const now = Date.now();
    const recent = (this.spent.get(userId) ?? []).filter((at) => now - at < HOUR_MS);
    if (recent.length >= limit) throw wsError("RATE_LIMITED", `At most ${limit} drafts an hour: try again later`);
    recent.push(now);
    this.spent.set(userId, recent);
  }
}

const oneLine = (value: string): string => value.replace(/[\r\n\t]+/g, " ").trim();

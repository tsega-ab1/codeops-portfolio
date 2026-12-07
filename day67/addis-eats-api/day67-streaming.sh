#!/usr/bin/env bash
# Adds the Day 67 dish-description HTTP trigger and streams only to the authenticated requesting socket.
set -euo pipefail
[ -f src/realtime/orders.gateway.ts ] && [ -f src/ai/ai.module.ts ] || { echo "Run after day67-ai.sh inside day67/addis-eats-api"; exit 1; }

cat > src/ai/dish-description.dto.ts <<'EOF'
import { IsString, MaxLength, MinLength } from "class-validator";
export class DraftDishDescriptionDto {
  @IsString() @MinLength(3) @MaxLength(80) socketId!: string;
}
EOF

cat > src/ai/dish-description.controller.ts <<'EOF'
import { Body, Controller, ForbiddenException, Param, ParseIntPipe, Post } from "@nestjs/common";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { ApiAcceptedResponse, ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser } from "../common/decorators/current-user.decorator.js";
import { Roles } from "../common/decorators/roles.decorator.js";
import type { AuthenticatedUser } from "../common/auth/auth.types.js";
import { DishesService } from "../dishes/dishes.service.js";
import { DraftDishDescriptionDto } from "./dish-description.dto.js";

@ApiTags("dish descriptions")
@ApiBearerAuth("bearer")
@Controller("dishes")
export class DishDescriptionController {
  constructor(private readonly dishes: DishesService, private readonly events: EventEmitter2) {}

  @Post(":id/description/draft")
  @Roles("staff", "restaurant")
  @ApiAcceptedResponse({ description: "Accepted; chunks stream to the authenticated socketId via Day 66 Socket.IO." })
  draft(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: DraftDishDescriptionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const dish = this.dishes.findOne(id);
    const mayManage = user.roles.includes("staff") ||
      (user.roles.includes("restaurant") && user.restaurantId === dish.restaurantId);
    if (!mayManage) throw new ForbiddenException("You may only draft descriptions for your own menu");
    this.events.emit("dish.description.requested", {
      socketId: dto.socketId, userId: user.id, dishId: dish.id, dishName: dish.name,
    });
    return { status: "accepted", dishId: dish.id, message: "Draft is streaming; review it before publishing." };
  }
}
EOF

node <<'NODE'
const fs = require("node:fs");
const ap = "src/ai/ai.module.ts";
let a = fs.readFileSync(ap, "utf8");
if (!a.includes("DishDescriptionController")) {
  a = a.replace('import { SupportController } from "../support/support.controller.js";',
    'import { SupportController } from "../support/support.controller.js";\nimport { DishDescriptionController } from "./dish-description.controller.js";');
  a = a.replace("controllers: [SupportController]", "controllers: [SupportController, DishDescriptionController]");
}
fs.writeFileSync(ap, a);

const rp = "src/realtime/realtime.module.ts";
let r = fs.readFileSync(rp, "utf8");
if (!r.includes('AiModule')) {
  r = r.replace('import { OrdersModule } from "../orders/orders.module.js";',
    'import { OrdersModule } from "../orders/orders.module.js";\nimport { AiModule } from "../ai/ai.module.js";');
  r = r.replace("imports: [OrdersModule, JwtModule.register({})]", "imports: [OrdersModule, AiModule, JwtModule.register({})]");
}
fs.writeFileSync(rp, r);

const gp = "src/realtime/orders.gateway.ts";
let g = fs.readFileSync(gp, "utf8");
if (!g.includes('dish.description.requested')) {
  g = g.replace('import { Logger, UsePipes, ValidationPipe } from "@nestjs/common";',
    'import { Inject, Logger, UsePipes, ValidationPipe } from "@nestjs/common";');
  g = g.replace('import { WsAuthService } from "./ws-auth.service.js";',
    'import { WsAuthService } from "./ws-auth.service.js";\nimport { AI_SERVICE } from "../ai/ai.types.js";\nimport type { AiService } from "../ai/ai.types.js";\nimport { PromptService } from "../ai/prompt.service.js";');
  g = g.replace('    private readonly policy: OrderPolicy,\n  ) {}',
    '    private readonly policy: OrderPolicy,\n    @Inject(AI_SERVICE) private readonly ai: AiService,\n    private readonly prompts: PromptService,\n  ) {}');
  const marker = "  // ---- messages in.";
  const method = [
    '  // A REST request asks for a draft; this listener streams only to the authenticated requesting socket.',
    '  @OnEvent("dish.description.requested")',
    '  async streamDishDescription(event: { socketId: string; userId: number; dishId: number; dishName: string }): Promise<void> {',
    '    const client = this.server.sockets.get(event.socketId);',
    '    const user = (client?.data as SocketData | undefined)?.user;',
    '    if (!client || !user || user.id !== event.userId) return; // socket id is not an authorization credential',
    '    try {',
    '      for await (const piece of this.ai.stream({ system: this.prompts.dishDescriptionSystem, user: event.dishName, maxTokens: 120, temperature: 0.4 })) {',
    '        client.emit("dish.description.chunk", { dishId: event.dishId, piece });',
    '      }',
    '      client.emit("dish.description.done", { dishId: event.dishId });',
    '    } catch {',
    '      client.emit("dish.description.error", { dishId: event.dishId, message: "Could not complete the draft. Please try again." });',
    '    }',
    '  }',
    ''
  ].join("\n") + "\n";
  g = g.replace(marker, method + marker);
}
fs.writeFileSync(gp, g);
NODE
echo "Day 67 dish-description streaming wired to the Day 66 authenticated socket."

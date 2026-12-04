import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { OrdersModule } from "../orders/orders.module.js";
import { OrdersGateway } from "./orders.gateway.js";
import { WsAuthService } from "./ws-auth.service.js";

// A gateway is an ordinary provider: it injects OrdersService and the policy like anything else.
// OrdersModule does NOT import this module: orders emit application events and never learn that a socket exists.
@Module({
  imports: [OrdersModule, JwtModule.register({})], // the secret is passed per verify, from configuration
  providers: [WsAuthService, OrdersGateway],
})
export class RealtimeModule {}

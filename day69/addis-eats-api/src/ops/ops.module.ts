import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { AI_QUEUE, MAINTENANCE_QUEUE, NOTIFICATIONS_QUEUE } from "../queue/queue.constants.js";
import { LoopLagService } from "./loop-lag.service.js";
import { QueueWatchService } from "./queue-watch.service.js";

@Module({
  imports: [BullModule.registerQueue({ name: NOTIFICATIONS_QUEUE }, { name: AI_QUEUE }, { name: MAINTENANCE_QUEUE })],
  providers: [LoopLagService, QueueWatchService],
})
export class OpsModule {}

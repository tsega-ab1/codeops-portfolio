import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { MAINTENANCE_QUEUE } from "../queue/queue.constants.js";
import { MaintenanceScheduler } from "./maintenance.scheduler.js";
import { OrphanSweepService } from "./orphan-sweep.service.js";

@Module({
  imports: [ScheduleModule.forRoot(), BullModule.registerQueue({ name: MAINTENANCE_QUEUE })],
  providers: [OrphanSweepService, MaintenanceScheduler],
  exports: [OrphanSweepService],
})
export class MaintenanceModule {}

import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { MaintenanceModule } from "../maintenance/maintenance.module.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { OrdersModule } from "../orders/orders.module.js";
import { AI_QUEUE, MAINTENANCE_QUEUE, NOTIFICATIONS_QUEUE } from "../queue/queue.constants.js";
import { SupportModule } from "../support/support.module.js";
import { UsersModule } from "../users/users.module.js";
import { MaintenanceProcessor } from "./maintenance.processor.js";
import { NotificationsProcessor } from "./notifications.processor.js";
import { TriageProcessor } from "./triage.processor.js";

// THE WORKERS. They live in their own module, importing the modules whose services they call, so nothing imports them and no
// circular dependency appears. Today they run in the SAME process as the API (the repositories are in memory, so a second process
// would see nothing). In Module 7, with a database, this module is what a separate worker container boots.
@Module({
  imports: [
    OrdersModule,
    NotificationsModule,
    SupportModule,
    UsersModule,
    MaintenanceModule,
    BullModule.registerQueue({ name: NOTIFICATIONS_QUEUE }, { name: AI_QUEUE }, { name: MAINTENANCE_QUEUE }),
  ],
  providers: [NotificationsProcessor, TriageProcessor, MaintenanceProcessor],
})
export class JobsModule {}

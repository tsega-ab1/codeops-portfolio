import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { NOTIFICATIONS_QUEUE } from "../queue/queue.constants.js";
import { ConfigService } from "@nestjs/config";
import { BrokenMailerService } from "../mail/broken-mailer.service.js";
import { ConsoleMailerService } from "../mail/console-mailer.service.js";
import { mailDriver, mailOutDir } from "../mail/mail.config.js";
import { MAILER } from "../mail/mailer.service.js";
import type { MailerService } from "../mail/mailer.service.js";
import { SmtpMailerService } from "../mail/smtp-mailer.service.js";
import { RestaurantsModule } from "../restaurants/restaurants.module.js";
import { UsersModule } from "../users/users.module.js";
import { NotificationsService } from "./notifications.service.js";
import { OrderStatusNotificationListener } from "./order-status.listener.js";
import { SentLedger } from "./sent-ledger.js";

@Module({
  imports: [UsersModule, RestaurantsModule, BullModule.registerQueue({ name: NOTIFICATIONS_QUEUE })], // who owns the order, which restaurant it is, and where the confirmation job goes
  providers: [
    // THE line that decides which mailer is in use (fourth time this module: repository, storage, and now mail)
    {
      provide: MAILER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): MailerService => {
        const env = { NODE_ENV: config.get<string>("NODE_ENV"), MAIL_DRIVER: config.get<string>("MAIL_DRIVER") };
        switch (mailDriver(env)) {
          case "smtp":
            return new SmtpMailerService({
              host: config.getOrThrow<string>("SMTP_HOST"),
              port: Number(config.getOrThrow<string>("SMTP_PORT")),
              user: config.getOrThrow<string>("SMTP_USER"),
              pass: config.getOrThrow<string>("SMTP_PASS"),
              from: config.getOrThrow<string>("MAIL_FROM"),
            });
          case "broken":
            return new BrokenMailerService();
          default:
            return new ConsoleMailerService(mailOutDir({ MAIL_OUT_DIR: config.get<string>("MAIL_OUT_DIR") }), Number(config.get<string>("MAIL_DELAY_MS") ?? 0));
        }
      },
    },
    SentLedger,
    NotificationsService,
    OrderStatusNotificationListener,
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}

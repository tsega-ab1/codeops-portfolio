import type { MailerService } from "./mailer.service.js";

// A mailer that always fails: it proves that a mail outage does not fail an order. Development only (validate-env refuses it in production).
export class BrokenMailerService implements MailerService {
  async send(): Promise<void> {
    throw new Error("Mail provider unavailable (BrokenMailerService: deliberate failure)");
  }
}

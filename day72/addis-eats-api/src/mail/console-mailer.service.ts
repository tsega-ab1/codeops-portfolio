import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Logger } from "@nestjs/common";
import { maskEmail } from "./mask-email.js";
import type { MailerService, SendMailInput } from "./mailer.service.js";

// The development mailer. Nothing is sent anywhere: it logs that a send happened (to a MASKED address) and writes the HTML and
// text to a folder, so you open it in a browser and see exactly what the customer would. That file is the whole template workflow:
// edit, place an order, refresh. The folder holds customers' names and orders, so ./tmp is in .gitignore.
export class ConsoleMailerService implements MailerService {
  private readonly logger = new Logger("Mail");

  constructor(
    private readonly outDir: string,
    private readonly delayMs = 0, // development only: proves a slow provider cannot slow down an order
  ) {}

  async send(input: SendMailInput): Promise<void> {
    if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    await mkdir(this.outDir, { recursive: true });

    // The file name comes from OUR idempotency key, never from anything a caller typed, and is still sanitised (Day 64's lesson)
    const stamp = Date.now();
    const slug = (input.idempotencyKey ?? "message").toLowerCase().replace(/[^a-z0-9_-]+/g, "_").slice(0, 80); // no dots: ".." cannot appear
    await writeFile(join(this.outDir, `${stamp}-${slug}.html`), input.html, "utf8");
    await writeFile(join(this.outDir, `${stamp}-${slug}.txt`), input.text, "utf8");

    this.logger.log(`to=${maskEmail(input.to)} subject="${input.subject}"`);
  }
}

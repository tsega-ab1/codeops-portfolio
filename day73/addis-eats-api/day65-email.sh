#!/usr/bin/env bash
# Day 65 - Email & notifications, on top of Day 64.
# Run it from INSIDE day65/addis-eats-api/ (a copy of day64/addis-eats-api):   bash day65-email.sh
set -e
[ -f src/common/storage/storage.module.ts ] && [ -f src/orders/orders.service.ts ] || { echo "Run this inside day65/addis-eats-api (a copy of Day 64)."; exit 1; }
mkdir -p src/mail/templates/partials src/notifications

echo "installing handlebars, mjml and nodemailer (mjml is large: about 200 packages)..."
npm install handlebars mjml nodemailer --no-audit --no-fund > /dev/null 2>&1 || { echo "npm install failed: are you online?"; exit 1; }
npm install -D @types/nodemailer @types/mjml --no-audit --no-fund > /dev/null 2>&1 || { echo "npm install of the type packages failed"; exit 1; }

# ------------------------------------------------------------------ 1. money, formatted once, in one function
cat > src/common/money.ts << 'EOF'
// Prices are integers of santim (100 santim = 1 ETB). This is the ONE place a santim amount becomes text, so the API,
// the receipt email and (later) the order screen can never disagree about a total.
export function formatEtb(santim: number): string {
  const sign = santim < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(santim));
  const birr = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, "0");
  return `${sign}${birr.toLocaleString("en-US")}.${cents} ETB`; // 24000 -> "240.00 ETB"
}
EOF

# ------------------------------------------------------------------ 2. the mailer, behind an interface (the fourth time)
cat > src/mail/mailer.service.ts << 'EOF'
// One method, on purpose. NOT sendOrderConfirmation / sendPasswordReset / sendWelcome: those are business concepts and belong in a
// service that composes a subject and a body and hands them to this. A mailer sends mail; it does not know what an order is.
export const MAILER = Symbol("MAILER");

export interface SendMailInput {
  to: string;
  subject: string;
  html: string;
  text: string; // never optional: an HTML-only message scores worse with every spam filter
  idempotencyKey?: string; // the same key must never send twice (see SentLedger)
}

export interface MailerService {
  send(input: SendMailInput): Promise<void>;
}
EOF

cat > src/mail/mask-email.ts << 'EOF'
// Day 60's redaction, applied at the source: alm***@example.et is enough to debug with, and is not a customer's address
// sitting in a log file that gets shipped to a third party.
export function maskEmail(address: string): string {
  const at = address.lastIndexOf("@");
  if (at < 1) return "***"; // not an address: reveal nothing
  const local = address.slice(0, at);
  const shown = local.length > 3 ? local.slice(0, 3) : local.slice(0, 1);
  return `${shown}***${address.slice(at)}`;
}

// A provider's error message often quotes the recipient ("550 user@example.et: mailbox unavailable"):
// mask any address inside free text before it reaches a log line.
export function maskEmailsIn(text: string): string {
  return text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (match) => maskEmail(match));
}
EOF

cat > src/mail/console-mailer.service.ts << 'EOF'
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
EOF

cat > src/mail/broken-mailer.service.ts << 'EOF'
import type { MailerService } from "./mailer.service.js";

// A mailer that always fails: it proves that a mail outage does not fail an order. Development only (validate-env refuses it in production).
export class BrokenMailerService implements MailerService {
  async send(): Promise<void> {
    throw new Error("Mail provider unavailable (BrokenMailerService: deliberate failure)");
  }
}
EOF

cat > src/mail/smtp-mailer.service.ts << 'EOF'
import { createTransport } from "nodemailer";
import type { Transporter } from "nodemailer";
import type { MailerService, SendMailInput } from "./mailer.service.js";

export interface SmtpOptions {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string; // must be at a domain YOU control, with SPF, DKIM and DMARC in its DNS
}

// The real mailer, over SMTP, for production. Credentials come from configuration, never from the source.
// The transport can be injected so a test can use nodemailer's jsonTransport and send nothing.
export class SmtpMailerService implements MailerService {
  private readonly transport: Transporter;

  constructor(
    private readonly options: SmtpOptions,
    transport?: Transporter,
  ) {
    this.transport =
      transport ??
      createTransport({
        host: options.host,
        port: options.port,
        secure: options.port === 465, // implicit TLS on 465; 587 upgrades with STARTTLS
        auth: { user: options.user, pass: options.pass },
      });
  }

  async send(input: SendMailInput): Promise<void> {
    await this.transport.sendMail({
      from: this.options.from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      // SMTP has no standard idempotency mechanism, so this header is informational: the SentLedger is the real defence.
      // (A provider's HTTP API usually accepts a real Idempotency-Key, which is one reason to prefer it.)
      ...(input.idempotencyKey ? { headers: { "X-Idempotency-Key": input.idempotencyKey } } : {}),
    });
  }
}
EOF

cat > src/mail/mail.config.ts << 'EOF'
import { resolve } from "node:path";

export type MailDriver = "console" | "smtp" | "broken";

// Production sends through SMTP; everything else writes files. MAIL_DRIVER overrides (and "broken" exists only outside production).
export function mailDriver(env: NodeJS.ProcessEnv = process.env): MailDriver {
  const configured = env["MAIL_DRIVER"];
  if (configured === "console" || configured === "smtp" || configured === "broken") return configured;
  return env["NODE_ENV"] === "production" ? "smtp" : "console";
}

export function mailOutDir(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env["MAIL_OUT_DIR"];
  return resolve(configured !== undefined && configured.trim() !== "" ? configured : "tmp/mail");
}

export function appUrl(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env["APP_URL"];
  return (configured !== undefined && configured.trim() !== "" ? configured.trim() : "http://localhost:5173").replace(/\/+$/, "");
}
EOF

# ------------------------------------------------------------------ 3. templates: MJML (compiled to the table markup clients need) + Handlebars (escapes by default)
cat > src/mail/templates/partials/header.hbs << 'EOF'
<mj-section background-color="#7a1f1f" padding="18px 24px">
  <mj-column>
    <mj-text color="#f4ead2" font-size="20px" font-weight="700" letter-spacing="0.5px">Addis Eats</mj-text>
  </mj-column>
</mj-section>
EOF

cat > src/mail/templates/partials/footer.hbs << 'EOF'
<mj-section padding="8px 24px 24px">
  <mj-column>
    <mj-divider border-width="1px" border-color="#e5ddcf" padding="0 0 12px"></mj-divider>
    <mj-text font-size="12px" color="#6b6257" line-height="18px">
      This is a receipt for an order you placed on Addis Eats. It is not a promotion, so there is nothing to unsubscribe from.<br>
      እናመሰግናለን
    </mj-text>
  </mj-column>
</mj-section>
EOF

cat > src/mail/templates/order-confirmed.mjml.hbs << 'EOF'
<mjml>
  <mj-head>
    <mj-title>{{subject}}</mj-title>
    <mj-preview>{{restaurantName}} has your order. Total {{total}}.</mj-preview>
    <mj-attributes>
      <mj-all font-family="-apple-system, 'Segoe UI', 'Helvetica Neue', 'Noto Sans Ethiopic', Arial, sans-serif"></mj-all>
      <mj-text font-size="16px" line-height="24px" color="#2b1a10"></mj-text>
    </mj-attributes>
  </mj-head>
  <mj-body width="600px" background-color="#f7f2e8">
    {{> header}}
    <mj-section background-color="#ffffff" padding="24px 24px 8px">
      <mj-column>
        <mj-text font-size="24px" line-height="30px" font-weight="700" padding-bottom="8px">Your order is confirmed</mj-text>
        <mj-text>ሰላም {{customer}},</mj-text>
        <mj-text>{{restaurantName}} has your order and is preparing it now.</mj-text>
      </mj-column>
    </mj-section>
    <mj-section background-color="#ffffff" padding="0 24px 8px">
      <mj-column>
        <mj-table font-size="16px" line-height="24px" color="#2b1a10" padding="0">
          {{#each lines}}
          <tr style="border-bottom:1px solid #e5ddcf;">
            <td style="padding:8px 0;">{{quantity}} × {{name}}</td>
            <td style="padding:8px 0;" align="right">{{lineTotal}}</td>
          </tr>
          {{/each}}
          <tr>
            <td style="padding:12px 0 0;"><strong>Total</strong></td>
            <td style="padding:12px 0 0;" align="right"><strong>{{total}}</strong></td>
          </tr>
        </mj-table>
      </mj-column>
    </mj-section>
    <mj-section background-color="#ffffff" padding="8px 24px 28px">
      <mj-column>
        <mj-text>Delivering to {{area}}. Order #{{id}}.</mj-text>
        <mj-button background-color="#7a1f1f" color="#f4ead2" font-size="16px" border-radius="6px" href="{{orderUrl}}" align="left" padding-top="12px">Track this order</mj-button>
      </mj-column>
    </mj-section>
    {{> footer}}
  </mj-body>
</mjml>
EOF

cat > src/mail/templates/order-confirmed.txt.hbs << 'EOF'
Your order is confirmed

Selam {{customer}},
{{restaurantName}} has your order and is preparing it now.

{{#each lines}}
{{quantity}} x {{name}}   {{lineTotal}}
{{/each}}
Total: {{total}}

Delivering to {{area}}. Order #{{id}}.
Track this order: {{orderUrl}}

This is a receipt for an order you placed on Addis Eats. It is not a promotion.
EOF

cat > src/mail/render-template.ts << 'EOF'
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Handlebars = require("handlebars");
import mjml2html = require("mjml");

// In src during development and tests, in dist after a build (nest-cli.json copies mail/templates/**).
const TEMPLATES = join(__dirname, "templates");
const read = (name: string): string => readFileSync(join(TEMPLATES, name), "utf8");

// Two Handlebars worlds on purpose:
//  - the HTML one ESCAPES every value (the default; never use triple braces here): a restaurant called  Yod's <Best> Doro  or a
//    customer with a bracket in their name must not break the markup or inject any;
//  - the text one does not escape, because "&#x27;" in a plain-text receipt is just wrong.
const html = Handlebars.create();
const text = Handlebars.create();
html.registerPartial("header", read("partials/header.hbs"));
html.registerPartial("footer", read("partials/footer.hbs"));

const htmlTemplate = html.compile(read("order-confirmed.mjml.hbs"));
const textTemplate = text.compile(read("order-confirmed.txt.hbs"), { noEscape: true });

export interface OrderConfirmedData {
  id: number;
  customer: string;
  restaurantName: string;
  area: string;
  subject: string;
  total: string; // already formatted by formatEtb
  orderUrl: string;
  lines: { quantity: number; name: string; lineTotal: string }[];
}

export async function renderOrderConfirmed(data: OrderConfirmedData): Promise<{ html: string; text: string }> {
  const compiled = await mjml2html(htmlTemplate(data), { validationLevel: "strict" });
  if (compiled.errors.length > 0) {
    throw new Error(`The order-confirmed template is invalid: ${compiled.errors.map((e) => e.formattedMessage).join("; ")}`);
  }
  return { html: compiled.html, text: textTemplate(data) };
}
EOF

# ------------------------------------------------------------------ 4. notifications: who decides to send, to whom, and exactly once
cat > src/notifications/sent-ledger.ts << 'EOF'
import { Injectable } from "@nestjs/common";

// "Have we already sent this?" The key encodes the RULE, so you can read when a message may go out again without reading any code:
//   order-confirmed:4821                  once, ever
//   order-status:4821:ON_THE_WAY          once per transition
// In memory today (a restart forgets), and a table with a UNIQUE key in Module 5.
//
// claim() checks AND records in one synchronous step, so two calls arriving together cannot both pass (a check-then-send-then-record
// would let both through). A FAILED send releases the claim, so a retry can send. (If the provider accepted the message but the answer
// was lost, a retry can duplicate it: that is what the provider-side idempotency key is for.)
@Injectable()
export class SentLedger {
  private readonly sent = new Set<string>();

  claim(key: string): boolean {
    if (this.sent.has(key)) return false;
    this.sent.add(key);
    return true;
  }

  release(key: string): void {
    this.sent.delete(key);
  }

  has(key: string): boolean {
    return this.sent.has(key);
  }
}
EOF

cat > src/notifications/notifications.service.ts << 'EOF'
import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";
import { formatEtb } from "../common/money.js";
import { appUrl } from "../mail/mail.config.js";
import { maskEmailsIn } from "../mail/mask-email.js";
import { MAILER } from "../mail/mailer.service.js";
import type { MailerService } from "../mail/mailer.service.js";
import { renderOrderConfirmed } from "../mail/render-template.js";
import type { Order } from "../orders/order.types.js";
import { RestaurantsService } from "../restaurants/restaurants.service.js";
import { UsersService } from "../users/users.service.js";
import { SentLedger } from "./sent-ledger.js";

// ONE place that decides what to say, to whom, and when. Controllers never mention mail; when SMS arrives, THIS changes and nothing else.
@Injectable()
export class NotificationsService {
  constructor(
    @InjectPinoLogger(NotificationsService.name) private readonly logger: PinoLogger,
    @Inject(MAILER) private readonly mailer: MailerService,
    private readonly users: UsersService,
    private readonly restaurants: RestaurantsService,
    private readonly ledger: SentLedger,
    private readonly config: ConfigService,
  ) {}

  // Called by OrdersService after the order is saved. It returns IMMEDIATELY and never throws: the order has succeeded, whatever
  // happens to the email. The .catch is the whole point: an unhandled promise rejection terminates the Node process by default, so
  // without it a mail provider having a bad afternoon would take the entire API down.
  // TODAY a failed send means a missing confirmation and a log line. Day 68's queue retries it until it works.
  orderPlaced(order: Order): void {
    void this.confirmOrder(order).catch((error: unknown) => {
      this.logger.error({ orderId: order.id, error: describe(error) }, `confirmation failed for order ${order.id}`);
    });
  }

  // Resolves true when a message was sent, false when nothing was (a duplicate, no owner, or a failure). Never rejects for a send failure.
  async confirmOrder(order: Order): Promise<boolean> {
    const key = `order-confirmed:${order.id}`;

    // The recipient is the USER WHO OWNS THE ORDER, resolved here: never an address from a request body (Day 62's ownership
    // question, applied to a recipient). The commonest email breach is not an attack; it is a loop that sends one customer's receipt to another.
    if (order.customerId === undefined) {
      this.logger.warn({ orderId: order.id }, "no confirmation: the order has no owner");
      return false;
    }
    const owner = await this.users.findById(order.customerId);
    if (!owner || owner.id !== order.customerId) {
      this.logger.error({ orderId: order.id, customerId: order.customerId }, "confirmation NOT sent: the order's owner could not be resolved");
      return false;
    }

    if (!this.ledger.claim(key)) {
      this.logger.info({ orderId: order.id }, "confirmation already sent: skipped");
      return false;
    }

    try {
      const restaurant = this.restaurants.findOne(order.restaurantId);
      const orderUrl = `${appUrl({ ...process.env, APP_URL: this.config.get<string>("APP_URL") })}/orders/${order.id}`;
      const total = formatEtb(order.totalSantim);
      // The subject is written for the LOCK SCREEN: about forty characters are all most people ever read.
      const subject = `Your ${oneLine(restaurant.name)} order is confirmed — ${total}`;

      const { html, text } = await renderOrderConfirmed({
        id: order.id,
        customer: oneLine(order.customer),
        restaurantName: oneLine(restaurant.name),
        area: order.area,
        subject,
        total,
        orderUrl,
        lines: groupLines(order),
      });

      await this.mailer.send({ to: owner.email, subject, html, text, idempotencyKey: key });
      this.logger.info({ orderId: order.id, userId: owner.id }, "confirmation sent"); // an id, never the address
      return true;
    } catch (error) {
      this.ledger.release(key); // a failure must not block a retry
      this.logger.error({ orderId: order.id, error: describe(error) }, `confirmation failed for order ${order.id}`);
      return false;
    }
  }
}

// A name from a person never gets to add lines to a subject or a text body
const oneLine = (value: string): string => value.replace(/[\r\n\t]+/g, " ").trim();

// The order stores one entry per item ordered; a receipt shows "2 x Doro Wat   480.00 ETB"
function groupLines(order: Order): { quantity: number; name: string; lineTotal: string }[] {
  const groups = new Map<string, { quantity: number; name: string; priceSantim: number }>();
  for (const dish of order.dishes) {
    const key = `${dish.name}\u0000${dish.priceSantim}`;
    const group = groups.get(key) ?? { quantity: 0, name: oneLine(dish.name), priceSantim: dish.priceSantim };
    group.quantity += 1;
    groups.set(key, group);
  }
  return [...groups.values()].map((g) => ({ quantity: g.quantity, name: g.name, lineTotal: formatEtb(g.quantity * g.priceSantim) }));
}

// An error message from a provider often quotes the recipient address: mask it before it reaches a log
function describe(error: unknown): { name: string; message: string } {
  return error instanceof Error ? { name: error.name, message: maskEmailsIn(error.message) } : { name: "Error", message: maskEmailsIn(String(error)) };
}
EOF

cat > src/notifications/notifications.module.ts << 'EOF'
import { Module } from "@nestjs/common";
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
import { SentLedger } from "./sent-ledger.js";

@Module({
  imports: [UsersModule, RestaurantsModule], // who owns the order, and which restaurant it is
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
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
EOF

# ------------------------------------------------------------------ 5. wiring: orders call notifications, settings, assets, ignore rules
node - << 'NODE'
const fs = require("fs");
const edit = (f, fn) => { const t = fs.readFileSync(f, "utf8"); const r = fn(t); fs.writeFileSync(f, r); console.log(r === t ? "already " + f : "edited  " + f); };
const must = (t, from, to, what) => { if (!t.includes(from)) throw new Error("anchor not found for " + what); return t.replace(from, to); };

edit("src/orders/orders.service.ts", (t) => t.includes("NotificationsService") ? t : (() => {
  t = must(t, 'import { OrderPolicy } from "../common/policies/order.policy.js";', 'import { OrderPolicy } from "../common/policies/order.policy.js";\nimport { NotificationsService } from "../notifications/notifications.service.js";', "import");
  t = must(t, "    private readonly policy: OrderPolicy,\n  ) {}", "    private readonly policy: OrderPolicy,\n    private readonly notifications: NotificationsService,\n  ) {}", "constructor");
  return must(t, '    this.logger.debug({ order: saved }, "order saved");\n    return saved;', '    this.logger.debug({ order: saved }, "order saved");\n    this.notifications.orderPlaced(saved); // returns at once and never throws: the order has succeeded, whatever happens to the email\n    return saved;', "return in create");
})());

edit("src/orders/orders.module.ts", (t) => t.includes("NotificationsModule") ? t : (() => {
  t = must(t, 'import { RestaurantsModule } from "../restaurants/restaurants.module.js";', 'import { NotificationsModule } from "../notifications/notifications.module.js";\nimport { RestaurantsModule } from "../restaurants/restaurants.module.js";', "module import");
  return must(t, "imports: [RestaurantsModule, DishesModule],", "imports: [RestaurantsModule, DishesModule, NotificationsModule],", "module imports array");
})());

// settings that must be right at startup, not at the first email
edit("src/config/validate-env.ts", (t) => t.includes("MAIL_DRIVER") ? t : t.replace(/\n  for \(const name of \[/, `
  // MAIL: the driver, and in production the real SMTP settings (a missing one stops the app now, not at the first order)
  const production = env["NODE_ENV"] === "production";
  const driver = env["MAIL_DRIVER"] ?? (production ? "smtp" : "console");
  if (!["console", "smtp", "broken"].includes(String(driver))) {
    throw new Error("MAIL_DRIVER must be console, smtp or broken.");
  }
  if (production && driver === "broken") throw new Error("MAIL_DRIVER=broken is not allowed in production.");
  if (production && env["MAIL_DELAY_MS"]) throw new Error("MAIL_DELAY_MS is a development setting and is not allowed in production.");
  if (driver === "smtp") {
    for (const name of ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "MAIL_FROM"]) {
      if (typeof env[name] !== "string" || env[name] === "") throw new Error(\`\${name} is required when MAIL_DRIVER is smtp (production sends through SMTP).\`);
    }
    if (!/^[1-9]\\d*$/.test(String(env["SMTP_PORT"]))) throw new Error("SMTP_PORT must be a whole number such as 465 or 587.");
    // gmail.com and friends publish a DMARC policy that rejects mail they did not send: the From address must be at a domain you control
    if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(String(env["MAIL_FROM"])) || /@(gmail|googlemail|yahoo|outlook|hotmail)\\./i.test(String(env["MAIL_FROM"]))) {
      throw new Error("MAIL_FROM must be an address at a domain you control (for example Addis Eats <orders@addiseats.et>), never a free mailbox provider.");
    }
  }
  if (env["MAIL_DELAY_MS"] !== undefined && env["MAIL_DELAY_MS"] !== "" && !/^[1-9]\\d*$/.test(String(env["MAIL_DELAY_MS"]))) {
    throw new Error("MAIL_DELAY_MS must be a positive whole number of milliseconds.");
  }
  if (env["APP_URL"] !== undefined && env["APP_URL"] !== "" && !/^https?:\\/\\/[^\\s]+$/.test(String(env["APP_URL"]))) {
    throw new Error("APP_URL must be a full URL such as https://addiseats.et.");
  }

  for (const name of [`));

// the templates are not TypeScript: tell the Nest CLI to copy them into dist
const cli = JSON.parse(fs.readFileSync("nest-cli.json", "utf8"));
cli.compilerOptions = cli.compilerOptions || {};
const assets = cli.compilerOptions.assets || [];
if (!assets.some((a) => a.include && a.include.includes("mail/templates"))) {
  assets.push({ include: "mail/templates/**/*", watchAssets: true });
  cli.compilerOptions.assets = assets;
  fs.writeFileSync("nest-cli.json", JSON.stringify(cli, null, 2) + "\n");
  console.log("edited  nest-cli.json (copy mail templates)");
}
NODE

cat >> .env.example << 'EOF'

# MAIL. Development writes each email to ./tmp/mail (an .html and a .txt you open in a browser) and sends NOTHING.
# Production sends through SMTP (MAIL_DRIVER defaults to smtp there, and the app refuses to start without the settings below).
# MAIL_DRIVER=console            # console | smtp | broken ("broken" always fails: it proves an outage cannot fail an order; never in production)
# MAIL_OUT_DIR=./tmp/mail
# MAIL_DELAY_MS=1500             # development only: make every send slow, to see that orders are not delayed
# SMTP_HOST=smtp.example-provider.com
# SMTP_PORT=465
# SMTP_USER=
# SMTP_PASS=
# MAIL_FROM="Addis Eats <orders@addiseats.et>"   # a domain YOU control, with SPF, DKIM and DMARC in its DNS
# The address the "Track this order" link points to (the frontend). Default http://localhost:5173
# APP_URL=http://localhost:5173
EOF
grep -qx "tmp/" .gitignore || printf 'tmp/\n' >> .gitignore
echo "edited  .gitignore (tmp/)"

# the production servers that two earlier scripts start have no SMTP settings: say so explicitly
sed -i 's/^start 3059 NODE_ENV=production$/start 3059 NODE_ENV=production MAIL_DRIVER=console/' attack.sh 2>/dev/null || true
sed -i 's/^NODE_ENV=production PORT=3056 node dist\/main.js/NODE_ENV=production MAIL_DRIVER=console PORT=3056 node dist\/main.js/' check-d60.sh 2>/dev/null || true
echo "edited  attack.sh and check-d60.sh (their production servers use MAIL_DRIVER=console)"

# ------------------------------------------------------------------ 6. specs (no network, no provider, nothing sent)
cat > src/common/money.spec.ts << 'EOF'
import { formatEtb } from "./money.js";

describe("formatEtb", () => {
  it.each([
    [24000, "240.00 ETB"],
    [5, "0.05 ETB"],
    [0, "0.00 ETB"],
    [100, "1.00 ETB"],
    [123456789, "1,234,567.89 ETB"],
    [-1550, "-15.50 ETB"],
  ])("%d santim is %s", (santim, text) => {
    expect(formatEtb(santim)).toBe(text);
  });
});
EOF

cat > src/mail/mask-email.spec.ts << 'EOF'
import { maskEmail, maskEmailsIn } from "./mask-email.js";

describe("maskEmail", () => {
  it("keeps three characters and the domain", () => expect(maskEmail("almaz@example.et")).toBe("alm***@example.et"));
  it("keeps ONE character of a very short name, so little is revealed", () => expect(maskEmail("ab@example.et")).toBe("a***@example.et"));
  it("reveals nothing about something that is not an address", () => {
    expect(maskEmail("not an address")).toBe("***");
    expect(maskEmail("@example.et")).toBe("***");
    expect(maskEmail("")).toBe("***");
  });
});

describe("maskEmailsIn (a provider's error message often quotes the recipient)", () => {
  it("masks every address inside free text", () => {
    const masked = maskEmailsIn("550 almaz@example.et: mailbox unavailable; cc dawit@example.et");
    expect(masked).toBe("550 alm***@example.et: mailbox unavailable; cc daw***@example.et");
    expect(masked).not.toMatch(/almaz@|dawit@/);
  });
  it("leaves text without an address alone", () => expect(maskEmailsIn("connection timed out")).toBe("connection timed out"));
});
EOF

cat > src/mail/console-mailer.service.spec.ts << 'EOF'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Logger } from "@nestjs/common";
import { ConsoleMailerService } from "./console-mailer.service.js";

describe("ConsoleMailerService", () => {
  let dir: string;
  let log: jest.SpyInstance;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "addis-mail-"));
    log = jest.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
  });
  afterEach(() => {
    log.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  });
  const input = { to: "almaz@example.et", subject: "Your Yod Abyssinia order is confirmed", html: "<p>hello</p>", text: "hello", idempotencyKey: "order-confirmed:4821" };

  it("writes the HTML and the plain text to files, and sends nothing anywhere", async () => {
    await new ConsoleMailerService(dir).send(input);
    const files = readdirSync(dir).sort();
    expect(files).toHaveLength(2);
    expect(files[0]).toMatch(/^\d+-order-confirmed_4821\.html$/);
    expect(readFileSync(join(dir, files[0]!), "utf8")).toBe("<p>hello</p>");
    expect(readFileSync(join(dir, files[1]!), "utf8")).toBe("hello");
  });

  it("logs a MASKED address and the subject, and never the full address or the body", async () => {
    await new ConsoleMailerService(dir).send(input);
    const line = String(log.mock.calls[0]?.[0]);
    expect(line).toBe('to=alm***@example.et subject="Your Yod Abyssinia order is confirmed"');
    expect(line).not.toContain("almaz@");
    expect(line).not.toContain("hello");
  });

  it("builds the file name from a SANITISED key, so a hostile key cannot write outside the folder", async () => {
    await new ConsoleMailerService(dir).send({ ...input, idempotencyKey: "../../etc/passwd" });
    const files = readdirSync(dir);
    expect(files).toHaveLength(2);
    expect(files.every((f) => !f.includes("/") && !f.includes(".."))).toBe(true);
    expect(existsSync(join(dir, "..", "etc"))).toBe(false);
  });

  it("can be made slow (development only), to show that a slow provider does not slow an order", async () => {
    const started = Date.now();
    await new ConsoleMailerService(dir, 60).send(input);
    expect(Date.now() - started).toBeGreaterThanOrEqual(50);
  });
});
EOF

cat > src/mail/smtp-mailer.service.spec.ts << 'EOF'
import { createTransport } from "nodemailer";
import { SmtpMailerService } from "./smtp-mailer.service.js";

describe("SmtpMailerService", () => {
  const options = { host: "smtp.example-provider.com", port: 465, user: "u", pass: "p", from: "Addis Eats <orders@addiseats.et>" };

  it("sends from the configured address, with both the HTML and the text, through the transport", async () => {
    const transport = createTransport({ jsonTransport: true }); // builds the message and sends NOTHING
    const spy = jest.spyOn(transport, "sendMail");
    await new SmtpMailerService(options, transport).send({ to: "almaz@example.et", subject: "S", html: "<p>h</p>", text: "t", idempotencyKey: "order-confirmed:1" });
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ from: options.from, to: "almaz@example.et", subject: "S", html: "<p>h</p>", text: "t", headers: { "X-Idempotency-Key": "order-confirmed:1" } }),
    );
  });

  it("lets a provider failure reach the caller (the NotificationsService is what catches it)", async () => {
    const transport = createTransport({ jsonTransport: true });
    (jest.spyOn(transport, "sendMail") as jest.SpyInstance).mockRejectedValue(new Error("connect ETIMEDOUT"));
    await expect(new SmtpMailerService(options, transport).send({ to: "a@example.et", subject: "S", html: "h", text: "t" })).rejects.toThrow("ETIMEDOUT");
  });
});
EOF

cat > src/notifications/notifications.service.spec.ts << 'EOF'
import type { ConfigService } from "@nestjs/config";
import type { PinoLogger } from "nestjs-pino";
import type { MailerService, SendMailInput } from "../mail/mailer.service.js";
import type { Order } from "../orders/order.types.js";
import type { RestaurantsService } from "../restaurants/restaurants.service.js";
import type { UsersService } from "../users/users.service.js";
import { NotificationsService } from "./notifications.service.js";
import { SentLedger } from "./sent-ledger.js";

const users = new Map([
  [2, { id: 2, email: "almaz@example.et" }],
  [3, { id: 3, email: "dawit@example.et" }],
]);

function setup(restaurantName = "Yod Abyssinia") {
  const sent: SendMailInput[] = [];
  const mailer = { send: jest.fn(async (input: SendMailInput) => void sent.push(input)) };
  const calls = { info: [] as unknown[][], warn: [] as unknown[][], error: [] as unknown[][] };
  const logger = {
    info: (...a: unknown[]) => calls.info.push(a),
    warn: (...a: unknown[]) => calls.warn.push(a),
    error: (...a: unknown[]) => calls.error.push(a),
  } as unknown as PinoLogger;
  const service = new NotificationsService(
    logger,
    mailer as MailerService,
    { findById: async (id: number) => users.get(id) } as unknown as UsersService,
    { findOne: () => ({ id: 1, name: restaurantName }) } as unknown as RestaurantsService,
    new SentLedger(),
    { get: () => undefined } as unknown as ConfigService,
  );
  return { service, mailer, sent, calls };
}

const order = (over: Partial<Order> = {}): Order => ({
  id: 4821, customer: "Almaz Bekele", customerId: 2, area: "Bole", status: "PENDING", restaurantId: 1, paymentMethod: "CASH",
  dishes: [{ name: "Doro Wat", priceSantim: 24000 }, { name: "Doro Wat", priceSantim: 24000 }, { name: "Injera", priceSantim: 1500 }],
  totalSantim: 49500, ...over,
});
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("NotificationsService: the order confirmation", () => {
  describe("what is sent, and to whom", () => {
    it("goes to the address of the USER WHO OWNS THE ORDER, resolved from the order, never from anything else", async () => {
      const { service, sent } = setup();
      await service.confirmOrder(order({ customerId: 3 }));
      expect(sent).toHaveLength(1);
      expect(sent[0]?.to).toBe("dawit@example.et");
    });

    it("has a subject you can read on a lock screen: the restaurant and the total", async () => {
      const { service, sent } = setup();
      await service.confirmOrder(order());
      expect(sent[0]?.subject).toBe("Your Yod Abyssinia order is confirmed — 495.00 ETB");
      expect(sent[0]!.subject.length).toBeLessThanOrEqual(60);
    });

    it("renders HTML that carries every fact: restaurant, lines, total, area, order number and ONE link back", async () => {
      const { service, sent } = setup();
      await service.confirmOrder(order());
      const html = sent[0]!.html;
      expect(html).toContain("Your order is confirmed");
      expect(html).toContain("Yod Abyssinia has your order");
      expect(html).toMatch(/2\s*×\s*Doro Wat/);
      expect(html).toContain("480.00 ETB");
      expect(html).toMatch(/1\s*×\s*Injera/);
      expect(html).toContain("495.00 ETB");
      expect(html).toContain("Delivering to Bole");
      expect(html).toContain("Order #4821");
      // a receipt, not an interface: exactly ONE external reference, the link back. That also means no web font (MJML imports a
      // Google font if the font stack names one: a request to a third party from the customer's mail client) and no tracking pixel.
      expect(html.match(/(?:href|src)="https?:\/\//g)).toHaveLength(1);
      expect(html).toContain('href="http://localhost:5173/orders/4821"');
      expect(html).not.toContain("<img");
      expect(html).not.toContain("fonts.googleapis.com");
    });

    it("renders a plain-text version that carries EVERY fact the HTML does", async () => {
      const { service, sent } = setup();
      await service.confirmOrder(order());
      const text = sent[0]!.text;
      for (const fact of ["Your order is confirmed", "Selam Almaz Bekele", "Yod Abyssinia has your order", "2 x Doro Wat", "480.00 ETB", "1 x Injera", "15.00 ETB", "Total: 495.00 ETB", "Delivering to Bole", "Order #4821", "http://localhost:5173/orders/4821"]) {
        expect(text).toContain(fact);
      }
    });

    it("sends an idempotency key that says when it may be sent again: once, ever", async () => {
      const { service, sent } = setup();
      await service.confirmOrder(order());
      expect(sent[0]?.idempotencyKey).toBe("order-confirmed:4821");
    });
  });

  describe("content from people is never trusted", () => {
    it("escapes HTML in a customer's or a restaurant's name, and leaves the plain text unescaped", async () => {
      const { service, sent } = setup("Yod's <b>Best</b> & Co");
      await service.confirmOrder(order({ customer: "<script>alert(1)</script>" }));
      expect(sent[0]!.html).not.toContain("<script>alert(1)</script>");
      expect(sent[0]!.html).not.toContain("<b>Best</b>");
      expect(sent[0]!.html).toContain("&lt;script&gt;");
      expect(sent[0]!.text).toContain("Yod's <b>Best</b> & Co has your order"); // text is not HTML: no &amp; and no &#x27;
    });

    it("cannot be made to add a header or a line to the subject", async () => {
      const { service, sent } = setup("Yod\r\nBcc: someone@example.et");
      await service.confirmOrder(order());
      expect(sent[0]!.subject).not.toMatch(/[\r\n]/);
    });
  });

  describe("what is refused (the tests that catch a loop sending one customer's receipt to another)", () => {
    it("sends NOTHING for an order with no owner, and says so", async () => {
      const { service, sent, calls } = setup();
      expect(await service.confirmOrder(order({ customerId: undefined }))).toBe(false);
      expect(sent).toHaveLength(0);
      expect(calls.warn).toHaveLength(1);
    });
    it("sends NOTHING when the owner cannot be found, and says so loudly", async () => {
      const { service, sent, calls } = setup();
      expect(await service.confirmOrder(order({ customerId: 99 }))).toBe(false);
      expect(sent).toHaveLength(0);
      expect(calls.error).toHaveLength(1);
    });
  });

  describe("exactly once", () => {
    it("sends ONE message when the same order is announced twice", async () => {
      const { service, mailer } = setup();
      expect(await service.confirmOrder(order())).toBe(true);
      expect(await service.confirmOrder(order())).toBe(false);
      expect(mailer.send).toHaveBeenCalledTimes(1);
    });
    it("sends ONE message even when two announcements arrive at the same moment", async () => {
      const { service, mailer } = setup();
      await Promise.all([service.confirmOrder(order()), service.confirmOrder(order())]);
      expect(mailer.send).toHaveBeenCalledTimes(1);
    });
    it("sends one message PER ORDER: a different order is a different key", async () => {
      const { service, mailer } = setup();
      await service.confirmOrder(order({ id: 1 }));
      await service.confirmOrder(order({ id: 2 }));
      expect(mailer.send).toHaveBeenCalledTimes(2);
    });
  });

  describe("a mail outage must not fail an order", () => {
    it("never throws when the mailer fails: it logs, and returns false", async () => {
      const { service, mailer, calls } = setup();
      mailer.send.mockRejectedValueOnce(new Error("provider is down"));
      await expect(service.confirmOrder(order())).resolves.toBe(false);
      expect(calls.error).toHaveLength(1);
    });
    it("lets a retry send after a failure (a failure releases the claim)", async () => {
      const { service, mailer } = setup();
      mailer.send.mockRejectedValueOnce(new Error("provider is down"));
      expect(await service.confirmOrder(order())).toBe(false);
      expect(await service.confirmOrder(order())).toBe(true);
    });
    it("orderPlaced returns at once with nothing, and a failing mailer produces a log line, not an unhandled rejection", async () => {
      const { service, mailer, calls } = setup();
      mailer.send.mockRejectedValue(new Error("provider is down"));
      expect(service.orderPlaced(order())).toBeUndefined();
      await settle();
      await settle();
      expect(calls.error.length).toBeGreaterThan(0);
    });
    it("survives even a broken order (no restaurant to find) without throwing", async () => {
      const { service } = setup();
      (service as unknown as { restaurants: { findOne: () => never } }).restaurants = { findOne: () => { throw new Error("no such restaurant"); } };
      await expect(service.confirmOrder(order())).resolves.toBe(false);
    });
  });

  describe("logs never carry a customer's address", () => {
    it("logs ids on success, and not the address", async () => {
      const { service, calls } = setup();
      await service.confirmOrder(order());
      expect(JSON.stringify(calls)).not.toContain("almaz@example.et");
      expect(JSON.stringify(calls.info)).toContain('"userId":2');
    });
    it("masks an address that a provider's error message quotes", async () => {
      const { service, mailer, calls } = setup();
      mailer.send.mockRejectedValueOnce(new Error("550 almaz@example.et: mailbox unavailable"));
      await service.confirmOrder(order());
      const logged = JSON.stringify(calls.error);
      expect(logged).toContain("alm***@example.et");
      expect(logged).not.toContain("almaz@example.et");
    });
  });
});
EOF

# ------------------------------------------------------------------ 7. the mail matrix: it starts its OWN servers, so it can break a mailer on purpose
cat > mail-matrix.sh << 'EOF'
#!/usr/bin/env bash
# The Day 65 mail matrix. It builds the app and starts its OWN copies on ports 3061 and 3062, so it can slow a mailer down and
# break one on purpose. Nothing is ever sent anywhere: the console mailer writes files to a temporary folder.
# Usage:  bash mail-matrix.sh
cd "$(dirname "$0")" || exit 1
[ -f .env ] || { echo "No .env here: copy .env.example and fill it in."; exit 1; }
echo "building..."; npx nest build > /dev/null || { echo "build failed"; exit 1; }
set -a; . ./.env; set +a
for var in MAIL_DRIVER MAIL_DELAY_MS MAIL_OUT_DIR NODE_ENV; do unset "$var"; done

OUT=$(mktemp -d); LOGA=$(mktemp); LOGB=$(mktemp); PIDS=()
cleanup() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null; done; rm -rf "$OUT" "$LOGA" "$LOGB"; }
trap cleanup EXIT
pass=0; fail=0
ok()  { pass=$((pass + 1)); printf 'PASS  %s\n' "$1"; }
bad() { fail=$((fail + 1)); printf 'FAIL  %s   (%s)\n' "$1" "$2"; }

start() { local port=$1 log=$2; shift 2; env PORT="$port" "$@" node dist/main.js > "$log" 2>&1 & PIDS+=($!); }
wait_up() { for _ in $(seq 1 40); do curl -s -o /dev/null "http://localhost:$1/api/v1/health" && return 0; sleep 0.5; done; return 1; }
json() { node -p "const j=JSON.parse(require('fs').readFileSync(0,'utf8')); $1" 2>/dev/null; }
login() { curl -s -X POST "$1/auth/login" -H 'Content-Type: application/json' -d "{\"email\":\"almaz@example.et\",\"password\":\"$SEED_PASSWORD\"}" | json 'j.accessToken'; }
etb() { node -p "const n=$1; Math.floor(n/100).toLocaleString('en-US')+'.'+String(n%100).padStart(2,'0')+' ETB'"; }

# A: the console mailer, made SLOW (1.5 s) so we can see that orders do not wait for it.  B: a mailer that always fails.
start 3061 "$LOGA" MAIL_DRIVER=console MAIL_DELAY_MS=1500 MAIL_OUT_DIR="$OUT" THROTTLE_STRICT_LIMIT=10000
start 3062 "$LOGB" MAIL_DRIVER=broken MAIL_OUT_DIR="$OUT/broken" THROTTLE_STRICT_LIMIT=10000
wait_up 3061 && wait_up 3062 || { echo "the servers did not start: see $LOGA and $LOGB"; cat "$LOGA" | tail -5; exit 1; }
A=http://localhost:3061/api/v1; B=http://localhost:3062/api/v1

echo "--- the confirmation (a slow mailer, to prove orders do not wait for it)"
TOKEN=$(login $A)
RNAME=$(curl -s $A/restaurants/1 | json 'j.name'); DISH=$(curl -s $A/restaurants/1/dishes | json 'j.items[0].id'); DNAME=$(curl -s $A/restaurants/1/dishes | json 'j.items[0].name')
BODY="{\"customer\":\"Almaz Bekele\",\"area\":\"Bole\",\"restaurantId\":1,\"paymentMethod\":\"CASH\",\"lines\":[{\"dishId\":$DISH,\"quantity\":2}]}"
RESP=$(curl -s -o /tmp/d65.order -w '%{http_code} %{time_total}' -X POST $A/orders -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "$BODY")
CODE=${RESP%% *}; SECS=${RESP##* }; ORDER=$(cat /tmp/d65.order); ID=$(printf '%s' "$ORDER" | json 'j.id'); TOTAL=$(printf '%s' "$ORDER" | json 'j.totalSantim')
[ "$CODE" = 201 ] && ok "1  POST /orders -> 201" || bad "1  POST /orders" "$CODE $ORDER"
node -e "process.exit(Number(process.argv[1]) < 1.0 ? 0 : 1)" "$SECS" && ok "2  the response took ${SECS}s while the mailer takes 1.5 s: mail is OFF the request path" || bad "2  the response waited for the mailer" "${SECS}s"
[ -z "$(ls "$OUT" 2>/dev/null | grep -v broken)" ] && ok "   ...and no email file exists yet (the send is still in progress)" || bad "email file already there" "$(ls "$OUT")"

for _ in $(seq 1 24); do ls "$OUT"/*order-confirmed_${ID}.html > /dev/null 2>&1 && break; sleep 0.5; done
HTML=$(ls "$OUT"/*order-confirmed_${ID}.html 2>/dev/null | head -1); TEXT=$(ls "$OUT"/*order-confirmed_${ID}.txt 2>/dev/null | head -1)
[ -n "$HTML" ] && [ -n "$TEXT" ] && ok "3  the .html and the .txt were written once the send finished" || bad "3  no email files" "$(ls "$OUT")"
TOTAL_TXT=$(etb "$TOTAL"); LINE_TXT=$(etb $((TOTAL)))
fact() { # fact FILE TEXT...
  local file=$1; shift; for f in "$@"; do grep -qF -- "$f" "$file" || { echo "$f"; return 1; }; done
}
MISSING=$(fact "$HTML" "$RNAME" "Order #$ID" "Delivering to Bole" "http://localhost:5173/orders/$ID" "$DNAME" "$TOTAL_TXT") && ok "4  the HTML carries the restaurant, the dish, the total ($TOTAL_TXT), the area, the order number and the link" || bad "4  HTML is missing a fact" "$MISSING"
MISSING=$(fact "$TEXT" "$RNAME" "Order #$ID" "Delivering to Bole" "http://localhost:5173/orders/$ID" "2 x $DNAME" "Total: $TOTAL_TXT") && ok "5  the plain-text version carries every one of them too" || bad "5  text is missing a fact" "$MISSING"
[ "$(ls "$OUT"/*order-confirmed_${ID}.html 2>/dev/null | wc -l | tr -d ' ')" = 1 ] && ok "6  exactly ONE confirmation for the order" || bad "6  more than one file" "$(ls "$OUT")"

echo "--- what the log says (criterion 3)"
grep -q 'to=alm\*\*\*@example.et' "$LOGA" && ok "7  the send is logged to a MASKED address (alm***@example.et)" || bad "7  no masked send line" "$(grep -c Mail "$LOGA") Mail lines"
grep -qE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' "$LOGA" && bad "8  a full email address is in the log" "$(grep -oE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' "$LOGA" | head -3 | tr '\n' ' ')" || ok "8  no log line contains a full email address"
SUBJECT=$(grep -o 'subject=\\"[^"]*' "$LOGA" | head -1)
printf '%s' "$SUBJECT" | grep -qF "$RNAME" && printf '%s' "$SUBJECT" | grep -qF "$TOTAL_TXT" && ok "9  the subject names the restaurant and the total (readable on a lock screen)" || bad "9  subject" "$SUBJECT"
grep -q '"msg":"confirmation sent"' "$LOGA" && ok "10 the log says the confirmation was sent, with ids only" || bad "10 no 'confirmation sent' line" ""

echo "--- a mail outage (a mailer that always fails)"
TOKENB=$(login $B)
RESP=$(curl -s -o /tmp/d65.orderb -w '%{http_code}' -X POST $B/orders -H "Authorization: Bearer $TOKENB" -H 'Content-Type: application/json' -d "$BODY"); IDB=$(json 'j.id' < /tmp/d65.orderb)
[ "$RESP" = 201 ] && ok "11 with the broken mailer, POST /orders still returns 201" || bad "11 POST /orders" "$RESP $(cat /tmp/d65.orderb)"
sleep 1
grep -q "confirmation failed for order $IDB" "$LOGB" && ok "12 ...and the failure is a log line: 'confirmation failed for order $IDB'" || bad "12 no failure line" "$(tail -3 "$LOGB" | cut -c1-200)"
[ "$(curl -s -o /dev/null -w '%{http_code}' $B/health)" = 200 ] && ok "13 the API is still up (no unhandled rejection took the process down)" || bad "13 the API is down" ""
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/orders -H "Authorization: Bearer $TOKENB" -H 'Content-Type: application/json' -d "$BODY")" = 201 ] && ok "14 and it keeps accepting orders" || bad "14 second order" ""
grep -qE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' "$LOGB" && bad "15 a full address is in the failure log" "" || ok "15 the failure log has no full address either"

echo "--- settings that must be right at startup, not at the first email"
refuses() { # refuses MESSAGE VAR=value...
  local want=$1; shift; local out; out=$(env "$@" PORT=3065 timeout 15 node dist/main.js 2>&1 | head -c 4000)
  printf '%s' "$out" | grep -qF -- "$want"
}
refuses "MAIL_DRIVER=broken is not allowed in production" NODE_ENV=production MAIL_DRIVER=broken && ok "16 the broken mailer is refused in production" || bad "16 broken mailer in production" ""
refuses "SMTP_HOST is required" NODE_ENV=production && ok "17 production without SMTP settings stops at startup, not at the first order" || bad "17 production without SMTP" ""
refuses "never a free mailbox provider" NODE_ENV=production SMTP_HOST=h SMTP_PORT=465 SMTP_USER=u SMTP_PASS=p MAIL_FROM=orders@gmail.com && ok "18 a From address at gmail.com is refused (it would fail DMARC)" || bad "18 gmail From" ""
grep -qx 'tmp/' .gitignore && ok "19 ./tmp is in .gitignore (the rendered emails hold customers' names and orders)" || bad "19 .gitignore" ""

echo; echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
EOF
chmod +x mail-matrix.sh

# ------------------------------------------------------------------ 8. the written standard and the README
node - << 'NODE'
const fs = require("fs");
const edit = (f, fn) => { if (!fs.existsSync(f)) { console.log("skipped " + f); return; } const t = fs.readFileSync(f, "utf8"); const r = fn(t); fs.writeFileSync(f, r); console.log(r === t ? "already " + f : "edited  " + f); };

edit("docs/api-standard.md", (t) => t.includes("## 12. Notifications") ? t : t.trimEnd() + `

## 12. Notifications (Day 65)

- **Transactional only.** Addis Eats sends a receipt for something the customer just did. Anything the customer did not ask for is marketing, needs explicit consent and an unsubscribe, and is sent from a separate domain. The confirmation contains no promotion, no tracking pixel and exactly one link (back to the app).
- **One place decides.** \`NotificationsService\` composes the message and calls \`MailerService.send\` (one method). Controllers never mention mail. The mailer is chosen by one provider entry in \`NotificationsModule\` (\`MAIL_DRIVER\`: \`console\` in development, \`smtp\` in production).
- **The recipient is the order's owner**, resolved from the order (\`customerId\`), never an address from a request body. An order with no resolvable owner sends nothing and is logged.
- **Never in the request path.** \`OrdersService\` calls \`orderPlaced\` without awaiting it, and it never throws: a mail outage is a log line, never a failed order. (Today a failed send means a missing confirmation; Day 68's queue retries it until it works.)
- **Exactly once.** Every notification has an idempotency key that encodes its rule (\`order-confirmed:4821\`: once, ever). A second announcement sends nothing; a failed send releases the key so a retry can send.
- **Logs:** an id, never an address and never a body. Where an address is useful for debugging it is masked (\`alm***@example.et\`), including inside a provider's error message.
- **Content:** every email has an HTML and a plain-text version carrying the same facts, and a subject written for the lock screen (restaurant and total). Names are escaped in HTML. Email never carries a password, a full card number, a long-lived code or a session token.
- **Channels:** must they act, and how soon? Act within minutes: SMS or push. Something to keep: email. Something they are already looking at: in-app (Day 66). See the README for the table.
`);

edit("README.md", (t) => t.includes("### Notifications (Day 65)") ? t : t.trimEnd() + `

### Notifications (Day 65)
Placing an order now sends the customer a confirmation. In development **nothing is sent anywhere**: the console mailer writes the email to \`./tmp/mail\` (an \`.html\` and a \`.txt\`) and logs a line with a masked address. Open the \`.html\` in a browser to see exactly what the customer would. Edit a template, place an order, refresh: two seconds per iteration.

**How it fits together**
| Piece | Does | File |
|---|---|---|
| \`MailerService\` | One method, \`send({ to, subject, html, text, idempotencyKey })\`. Knows nothing about orders. | \`mail/mailer.service.ts\` |
| \`ConsoleMailerService\` | Development: logs \`to=alm***@example.et subject="..."\`, writes the files | \`mail/console-mailer.service.ts\` |
| \`SmtpMailerService\` | Production: nodemailer over SMTP, credentials from \`.env\` | \`mail/smtp-mailer.service.ts\` |
| \`NotificationsService\` | Decides what to say, to whom, and whether it was already sent | \`notifications/notifications.service.ts\` |
| \`SentLedger\` | "Have we sent this key?" in one synchronous step, so two announcements together send once | \`notifications/sent-ledger.ts\` |
| Templates | MJML (compiled to the table markup email clients need) rendered by Handlebars, which escapes every value | \`mail/templates/\` |

**Decisions**
- **Transactional only.** A receipt for something the customer just did: no promotion, no unsubscribe, no tracking pixel, one link back to the app. Anything they did not ask for would be marketing (consent, a separate domain).
- **The mailer is the fourth interface this module** (repository, storage, mailer; the database comes in Module 5). \`MAIL_DRIVER\` picks the implementation in one provider entry.
- **The address comes from the order's owner**, never from a request body. No owner, or an owner that cannot be found, sends nothing and logs it.
- **A mail outage cannot fail an order.** \`orderPlaced\` is not awaited and never throws; \`.catch\` logs, because an unhandled rejection would terminate the process. Set \`MAIL_DRIVER=broken\` to see it: the order still returns 201 and the log has \`confirmation failed for order N\`.
- **Exactly once.** The key \`order-confirmed:<id>\` means "once, ever". A failed send releases the key so a retry can send. The ledger is in memory (a restart forgets it): a table with a UNIQUE key in Module 5, and the provider's own idempotency key as a second defence.
- **HTML and plain text carry the same facts**, and the subject is written for the lock screen: \`Your Yod Abyssinia order is confirmed — 240.00 ETB\`.
- **Logs hold an id, never an address or a body.** Even a provider's error message, which often quotes the recipient, is masked before it is logged.
- **Production refuses to start** without its SMTP settings (and refuses a \`MAIL_FROM\` at gmail.com, which would fail DMARC), rather than failing at the first customer's order.
- **\`./tmp\` is gitignored:** the rendered files hold real names and orders.

**Which channel for which notification?** Must they act, and how soon?
| Notification | Channel | Why |
|---|---|---|
| Order confirmed | Email (built today), and in-app | A receipt to keep; nothing to act on |
| Order status changed | In-app, live (Day 66) | They are already watching the screen |
| The rider is outside | SMS | They must act now and may not have the app open |
| A restaurant's new order | In-app, with a sound | A kitchen tablet that is always on |
| Payment failed | SMS and email | Money, and it needs a record |
| Password reset | Email only | It must reach a verified address |

**Real delivery needs DNS, not code:** a domain you control with SPF, DKIM and DMARC records (start DMARC at \`p=none\`), a provider account, and \`MAIL_FROM\` at that domain. That is Module 7.

Checks: \`npm test\`, then \`bash mail-matrix.sh\` (it builds, starts its own servers, slows one mailer down and breaks another on purpose).
`);
NODE

echo
echo "Done. Next:  npx tsc --noEmit && npm test && npm run start:dev:relaxed"
echo "Place an order in Swagger or with curl, then open the newest file in ./tmp/mail in a browser."
echo "And the matrix (it starts its own servers):  bash mail-matrix.sh"

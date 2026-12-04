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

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

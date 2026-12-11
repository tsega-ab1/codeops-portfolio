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

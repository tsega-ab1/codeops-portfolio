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

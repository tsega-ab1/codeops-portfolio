import type { ConnectionOptions } from "node:tls";

// Everything about Redis and the queues that is a SETTING, in one file (the same shape as mail.config.ts and storage.config.ts).
export interface RedisConnection {
  host: string;
  port: number;
  username?: string;
  password?: string;
  db?: number;
  tls?: ConnectionOptions;
}

export function redisUrl(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env["REDIS_URL"];
  return configured !== undefined && configured.trim() !== "" ? configured.trim() : "redis://127.0.0.1:6379";
}

// BullMQ and ioredis want an options OBJECT, not a url string, so the url is taken apart here. rediss:// means TLS.
export function redisConnection(url: string): RedisConnection {
  const parsed = new URL(url);
  const db = parsed.pathname.length > 1 ? Number(parsed.pathname.slice(1)) : undefined;
  return {
    host: parsed.hostname,
    port: parsed.port === "" ? 6379 : Number(parsed.port),
    ...(parsed.username !== "" ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password !== "" ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(db !== undefined && Number.isInteger(db) ? { db } : {}),
    ...(parsed.protocol === "rediss:" ? { tls: {} } : {}),
  };
}

// A positive whole number of milliseconds from a setting, or the default
export function envMs(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

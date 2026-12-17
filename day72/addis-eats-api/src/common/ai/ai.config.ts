export type AiDriver = "fake" | "openai";

// Production calls the real provider (and the app refuses to start without its key); everything else uses the fake.
export function aiDriver(env: NodeJS.ProcessEnv = process.env): AiDriver {
  const configured = env["AI_DRIVER"];
  if (configured === "fake" || configured === "openai") return configured;
  return env["NODE_ENV"] === "production" ? "openai" : "fake";
}

export function numberFrom(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

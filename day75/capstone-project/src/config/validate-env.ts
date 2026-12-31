// Runs once at startup. Missing or malformed configuration stops the app before it accepts traffic.
export function validateEnv(env: Record<string, unknown>): Record<string, unknown> {
  const required = (name: string): string => {
    const value = env[name];
    if (typeof value !== "string" || value === "") {
      throw new Error(`${name} is not set. Copy .env.example to .env and set it.`);
    }
    return value;
  };

  const access = required("JWT_ACCESS_SECRET");
  const refresh = required("JWT_REFRESH_SECRET");
  if (access.length < 32 || refresh.length < 32) {
    throw new Error("The JWT secrets must be at least 32 characters. Generate them with node -p \"require('crypto').randomBytes(48).toString('hex')\".");
  }
  if (access === refresh) throw new Error("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different values.");

  const databaseUrl = required("DATABASE_URL");
  let parsedDatabaseUrl: URL;
  try {
    parsedDatabaseUrl = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL.");
  }
  if (!["postgres:", "postgresql:"].includes(parsedDatabaseUrl.protocol)) {
    throw new Error("DATABASE_URL must use the postgres:// or postgresql:// protocol.");
  }
  if (parsedDatabaseUrl.searchParams.get("schema") !== "addis_eats") {
    throw new Error("DATABASE_URL must include ?schema=addis_eats to match the Prisma models and migration history.");
  }
  const poolMax = Number(env["DATABASE_POOL_MAX"] ?? 10);
  if (!Number.isInteger(poolMax) || poolMax < 1 || poolMax > 50) {
    throw new Error("DATABASE_POOL_MAX must be a whole number from 1 to 50.");
  }
  for (const name of ["DATABASE_POOL_TIMEOUT", "DATABASE_CONNECT_TIMEOUT"]) {
    const value = env[name];
    if (value !== undefined && value !== "" && !/^[1-9]\d*$/.test(String(value))) {
      throw new Error(`${name} must be a positive whole number of seconds.`);
    }
  }

  const production = env["NODE_ENV"] === "production";
  if (production) {
    const sslMode = (parsedDatabaseUrl.searchParams.get("sslmode") ?? "").toLowerCase();
    if (!["require", "verify-ca", "verify-full"].includes(sslMode)) {
      throw new Error("Production DATABASE_URL must enable TLS with sslmode=require, verify-ca, or verify-full.");
    }
  }
  const driver = env["MAIL_DRIVER"] ?? (production ? "smtp" : "console");
  if (!["console", "smtp", "broken"].includes(String(driver))) throw new Error("MAIL_DRIVER must be console, smtp or broken.");
  if (production && driver === "broken") throw new Error("MAIL_DRIVER=broken is not allowed in production.");
  if (production && env["MAIL_DELAY_MS"]) throw new Error("MAIL_DELAY_MS is a development setting and is not allowed in production.");
  if (driver === "smtp") {
    for (const name of ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "MAIL_FROM"]) {
      if (typeof env[name] !== "string" || env[name] === "") throw new Error(`${name} is required when MAIL_DRIVER is smtp.`);
    }
    if (!/^[1-9]\d*$/.test(String(env["SMTP_PORT"]))) throw new Error("SMTP_PORT must be a whole number such as 465 or 587.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(env["MAIL_FROM"])) || /@(gmail|googlemail|yahoo|outlook|hotmail)\./i.test(String(env["MAIL_FROM"]))) {
      throw new Error("MAIL_FROM must be an address at a domain you control, never a free mailbox provider.");
    }
  }
  if (env["MAIL_DELAY_MS"] !== undefined && env["MAIL_DELAY_MS"] !== "" && !/^[1-9]\d*$/.test(String(env["MAIL_DELAY_MS"]))) {
    throw new Error("MAIL_DELAY_MS must be a positive whole number of milliseconds.");
  }
  if (env["APP_URL"] !== undefined && env["APP_URL"] !== "" && !/^https?:\/\/[^\s]+$/.test(String(env["APP_URL"]))) {
    throw new Error("APP_URL must be a full URL such as https://addiseats.et.");
  }

  for (const name of ["JWT_ACCESS_EXPIRES_IN", "JWT_REFRESH_EXPIRES_IN"]) {
    const value = env[name];
    if (value !== undefined && value !== "" && !(typeof value === "string" && /^\d+[smhd]$/.test(value))) {
      throw new Error(`${name} must be a number and one of s, m, h, d (for example 15m).`);
    }
  }
  const origins = env["CORS_ORIGINS"];
  if (typeof origins === "string" && origins.trim() !== "") {
    for (const origin of origins.split(",").map((item) => item.trim())) {
      if (!/^https?:\/\/[^/\s*]+$/.test(origin)) throw new Error(`CORS_ORIGINS must contain exact origins. Invalid: "${origin}"`);
    }
  }

  const aiDriver = env["AI_DRIVER"] || (production ? "openai" : "fake");
  if (!["fake", "openai"].includes(String(aiDriver))) throw new Error("AI_DRIVER must be fake or openai.");
  if (aiDriver === "openai") {
    for (const name of ["OPENAI_API_KEY", "OPENAI_MODEL"]) {
      if (typeof env[name] !== "string" || env[name] === "") throw new Error(`${name} is required when AI_DRIVER is openai.`);
    }
  }
  if (env["OPENAI_BASE_URL"] !== undefined && env["OPENAI_BASE_URL"] !== "" && !/^https?:\/\/[^\s]+$/.test(String(env["OPENAI_BASE_URL"]))) {
    throw new Error("OPENAI_BASE_URL must be a full URL.");
  }
  if (env["AI_FAKE_MODE"] !== undefined && env["AI_FAKE_MODE"] !== "") {
    if (production) throw new Error("AI_FAKE_MODE is a development setting and is not allowed in production.");
    if (!["normal", "nonjson", "invented", "error", "hang"].includes(String(env["AI_FAKE_MODE"]))) throw new Error("AI_FAKE_MODE must be normal, nonjson, invented, error or hang.");
  }
  for (const name of ["AI_TIMEOUT_MS", "AI_DAILY_TOKEN_BUDGET", "AI_DRAFTS_PER_HOUR", "AI_FAKE_DELAY_MS", "AI_FAKE_STREAM_DELAY_MS", "THROTTLE_SUPPORT_LIMIT"]) {
    const value = env[name];
    if (value !== undefined && value !== "" && !/^[1-9]\d*$/.test(String(value))) throw new Error(`${name} must be a positive whole number.`);
  }
  if (production && (env["AI_FAKE_DELAY_MS"] || env["AI_FAKE_STREAM_DELAY_MS"])) throw new Error("AI fake delays are development-only.");

  if (env["REDIS_URL"] !== undefined && env["REDIS_URL"] !== "" && !/^rediss?:\/\/[^\s]+$/.test(String(env["REDIS_URL"]))) {
    throw new Error("REDIS_URL must look like redis://127.0.0.1:6379 (rediss:// for TLS).");
  }
  for (const name of ["QUEUE_BACKOFF_MS", "QUEUE_ADD_TIMEOUT_MS", "QUEUE_STATS_LOG_MS", "LOOP_LAG_LOG_MS", "SWEEP_GRACE_MS", "SWEEP_BATCH"]) {
    const value = env[name];
    if (value !== undefined && value !== "" && !/^[1-9]\d*$/.test(String(value))) throw new Error(`${name} must be a positive whole number.`);
  }
  for (const name of ["SWEEP_DRY_RUN", "SCHEDULER_ENABLED"]) {
    const value = env[name];
    if (value !== undefined && value !== "" && value !== "true" && value !== "false") throw new Error(`${name} must be true or false.`);
  }
  if (env["SWEEP_CRON"] !== undefined && env["SWEEP_CRON"] !== "" && !/^\S+(\s+\S+){4,5}$/.test(String(env["SWEEP_CRON"]).trim())) {
    throw new Error("SWEEP_CRON must be a five- or six-field cron expression.");
  }
  for (const name of ["THROTTLE_LIMIT", "THROTTLE_STRICT_LIMIT", "THROTTLE_REGISTER_LIMIT", "THROTTLE_UPLOAD_LIMIT"]) {
    const value = env[name];
    if (value !== undefined && value !== "" && !/^[1-9]\d*$/.test(String(value))) throw new Error(`${name} must be a positive whole number.`);
  }

  if (!production) {
    const seed = env["SEED_PASSWORD"];
    if (typeof seed !== "string" || seed.length < 10) throw new Error("SEED_PASSWORD must be at least 10 characters.");
  }
  return env;
}

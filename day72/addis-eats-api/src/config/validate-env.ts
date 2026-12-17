const DURATION = /^\d+[smhd]$/;

// Runs once at startup. A missing or weak secret stops the app with a clear message
// instead of letting it run with something guessable.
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
    throw new Error(
      "The JWT secrets must be at least 32 characters. Generate one with: node -p \"require('crypto').randomBytes(48).toString('hex')\"",
    );
  }
  if (access === refresh) {
    // different secrets stop an access token being presented as a refresh token, and vice versa
    throw new Error("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different values.");
  }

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
      if (typeof env[name] !== "string" || env[name] === "") throw new Error(`${name} is required when MAIL_DRIVER is smtp (production sends through SMTP).`);
    }
    if (!/^[1-9]\d*$/.test(String(env["SMTP_PORT"]))) throw new Error("SMTP_PORT must be a whole number such as 465 or 587.");
    // gmail.com and friends publish a DMARC policy that rejects mail they did not send: the From address must be at a domain you control
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(env["MAIL_FROM"])) || /@(gmail|googlemail|yahoo|outlook|hotmail)\./i.test(String(env["MAIL_FROM"]))) {
      throw new Error("MAIL_FROM must be an address at a domain you control (for example Addis Eats <orders@addiseats.et>), never a free mailbox provider.");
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
    if (value !== undefined && value !== "" && !(typeof value === "string" && DURATION.test(value))) {
      throw new Error(`${name} must be a number and one of s, m, h, d (for example 15m).`);
    }
  }

  // CORS: an exact list of origins like https://addiseats.et. A wildcard is refused here, at startup.
  const origins = env["CORS_ORIGINS"];
  if (typeof origins === "string" && origins.trim() !== "") {
    for (const origin of origins.split(",").map((o) => o.trim())) {
      if (!/^https?:\/\/[^/\s*]+$/.test(origin)) {
        throw new Error(`CORS_ORIGINS must be a comma-separated list of exact origins such as https://addiseats.et (no *, no path, no trailing slash). Got: "${origin}"`);
      }
    }
  }

  // AI: production calls the real provider, and a missing key stops the app NOW, not at the first customer's message
  const aiProduction = env["NODE_ENV"] === "production";
  const aiDriver = env["AI_DRIVER"] || (aiProduction ? "openai" : "fake"); // an empty value counts as unset
  if (!["fake", "openai"].includes(String(aiDriver))) throw new Error("AI_DRIVER must be fake or openai.");
  if (aiDriver === "openai") {
    for (const name of ["OPENAI_API_KEY", "OPENAI_MODEL"]) {
      if (typeof env[name] !== "string" || env[name] === "") throw new Error(`${name} is required when AI_DRIVER is openai (production calls the real provider).`);
    }
  }
  if (env["OPENAI_BASE_URL"] !== undefined && env["OPENAI_BASE_URL"] !== "" && !/^https?:\/\/[^\s]+$/.test(String(env["OPENAI_BASE_URL"]))) {
    throw new Error("OPENAI_BASE_URL must be a full URL such as https://api.openai.com/v1.");
  }
  if (env["AI_FAKE_MODE"] !== undefined && env["AI_FAKE_MODE"] !== "") {
    if (aiProduction) throw new Error("AI_FAKE_MODE is a development setting and is not allowed in production.");
    if (!["normal", "nonjson", "invented", "error", "hang"].includes(String(env["AI_FAKE_MODE"]))) throw new Error("AI_FAKE_MODE must be normal, nonjson, invented, error or hang.");
  }
  for (const name of ["AI_TIMEOUT_MS", "AI_DAILY_TOKEN_BUDGET", "AI_DRAFTS_PER_HOUR", "AI_FAKE_DELAY_MS", "AI_FAKE_STREAM_DELAY_MS", "THROTTLE_SUPPORT_LIMIT"]) {
    const value = env[name];
    if (value !== undefined && value !== "" && !/^[1-9]\d*$/.test(String(value))) throw new Error(`${name} must be a positive whole number.`);
  }
  if (aiProduction && (env["AI_FAKE_DELAY_MS"] || env["AI_FAKE_STREAM_DELAY_MS"])) throw new Error("AI_FAKE_DELAY_MS and AI_FAKE_STREAM_DELAY_MS are development settings and are not allowed in production.");

  // QUEUE (Day 68): Redis is where the jobs live. These are all optional; the defaults work with the Docker command in the README.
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
    throw new Error('SWEEP_CRON must be a cron expression of five or six fields, such as "0 3 * * 0".');
  }

  for (const name of ["THROTTLE_LIMIT", "THROTTLE_STRICT_LIMIT", "THROTTLE_REGISTER_LIMIT", "THROTTLE_UPLOAD_LIMIT"]) {
    const value = env[name];
    if (value !== undefined && value !== "" && !/^[1-9]\d*$/.test(String(value))) {
      throw new Error(`${name} must be a positive whole number.`);
    }
  }

  if (env["NODE_ENV"] !== "production") {
    const seed = env["SEED_PASSWORD"];
    if (typeof seed !== "string" || seed.length < 10) {
      throw new Error("SEED_PASSWORD must be at least 10 characters (the development users' password).");
    }
  }
  return env;
}

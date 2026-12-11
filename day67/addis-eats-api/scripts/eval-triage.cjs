// Run the twenty cases through the REAL TriageService with whatever AI_DRIVER is configured, and print a SCORE.
//   npm run eval:triage                      the fake (free, offline)
//   AI_DRIVER=openai OPENAI_API_KEY=... OPENAI_MODEL=... npm run eval:triage     the real provider: do this DELIBERATELY, before a prompt change ships
// It is not part of the ordinary test suite: twenty real calls per run cost money and need a key. A prompt-evaluation run is a separate job.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
try { require("dotenv").config({ quiet: true }); } catch { /* the app loads .env itself */ }

(async () => {
  const { NestFactory } = require("@nestjs/core");
  const { AppModule } = require("../dist/app.module");
  const { TriageService } = require("../dist/support/triage.service");
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ["error"] });
  const triage = app.get(TriageService);
  const cases = JSON.parse(readFileSync(join(__dirname, "..", "dist", "support", "prompts", "triage.cases.json"), "utf8"));

  let hits = 0, inTok = 0, outTok = 0, fallbacks = 0;
  const misses = [];
  for (const c of cases) {
    const outcome = await triage.classify(c.text);
    inTok += outcome.audit.inTok; outTok += outcome.audit.outTok;
    if (outcome.status === "FALLBACK") fallbacks++;
    const ok = outcome.category === c.expect.category && (c.expect.urgency === undefined || outcome.urgency === c.expect.urgency);
    if (ok) hits++; else misses.push(`  miss: "${c.text}" -> ${outcome.category}/${outcome.urgency} (${outcome.status}), expected ${c.expect.category}${c.expect.urgency ? "/" + c.expect.urgency : ""}`);
  }
  const priceIn = Number(process.env.AI_PRICE_IN_PER_M ?? 0.15), priceOut = Number(process.env.AI_PRICE_OUT_PER_M ?? 0.6);
  const cost = (inTok * priceIn + outTok * priceOut) / 1e6;
  console.log(`\nprompt ${triage.prompt.version}   driver ${process.env.AI_DRIVER ?? "fake"}`);
  console.log(misses.join("\n") || "  no misses");
  console.log(`\nSCORE: ${hits}/${cases.length} (${Math.round((hits / cases.length) * 100)}%)   fallbacks: ${fallbacks}   tokens: ${inTok} in, ${outTok} out`);
  console.log(`this run cost about ${(cost * 100).toFixed(3)} US cents at ${priceIn}/${priceOut} dollars per million tokens (set AI_PRICE_IN_PER_M and AI_PRICE_OUT_PER_M to your provider's prices)`);
  console.log(`record this score, and the prompt version, in your notes every time you change the prompt.`);
  await app.close();
  process.exit(0);
})().catch((error) => { console.error(error); process.exit(1); });

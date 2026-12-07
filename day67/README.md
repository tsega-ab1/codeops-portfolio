# Day 67 — AI Model Integration

This day is built on the completed Day 66 Addis Eats API. It deliberately creates a **separate Day 67 snapshot** so Day 66 remains unchanged.

## Install into the project

From the repository root:

```bash
bash day67/setup-day67.sh
```

The setup script copies `day66/addis-eats-api/` to `day67/addis-eats-api/` and applies the Day 67 integration. It does not overwrite Day 66.

Then:

```bash
cd day67/addis-eats-api
npm install
cp .env.example .env   # if you do not already have a local .env
# Keep the Day 61 JWT secrets and SEED_PASSWORD in .env.
# For the no-key exercise use:
# AI_DRIVER=fake
npm run start:dev
```

## Day 67 deliverables

- `AiService` interface and `FakeAiService` (no key, no network).
- Gemini provider (`@google/genai`) and optional OpenAI provider behind the same interface.
- 10-second provider timeout, two retries for retryable provider failures, and bounded output tokens.
- Prompts in version-controlled files under `prompts/`.
- Support triage with validated DTO output and a safe fallback.
- Twenty prompt evaluation cases, including five Amharic examples; score is reported, not treated as a binary test.
- Six prompt-injection cases.
- No customer name, phone, address, or order history is sent to the provider.
- Dish-description drafting streams over the existing Day 66 Socket.IO connection to the requesting socket only.
- Token usage and latency are logged; prompt text and model output are not logged.
- AI is not called from order placement, payment, refunds, courier selection, or arithmetic.

## Environment

`AI_DRIVER=fake` is the default and works offline. To use the real provider, set `AI_DRIVER=openai`, `OPENAI_API_KEY`, and `OPENAI_MODEL`. Never put the key in frontend code or commit it.

## Checks

```bash
npm run build
npm test -- --runInBand
node scripts/triage-eval.mjs
```

The prompt evaluation script uses the fake by default, so the exercise is reproducible offline. A real-provider evaluation should be a deliberate, separately run job because it costs money and may vary between runs.

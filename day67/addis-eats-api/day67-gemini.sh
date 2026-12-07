#!/usr/bin/env bash
# Adds the Gemini Developer API provider to the Day 67 AI abstraction.
set -euo pipefail
[ -f src/ai/ai.module.ts ] && [ -f src/ai/ai.types.ts ] || {
  echo "Run after day67-ai.sh inside day67/addis-eats-api."
  exit 1
}
npm install @google/genai@^3 --save --no-audit --no-fund

cat > src/ai/gemini-ai.service.ts <<'EOF'
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { GoogleGenAI } from "@google/genai";
import type { AiService, CompletionInput, CompletionResult } from "./ai.types.js";

@Injectable()
export class GeminiAiService implements AiService {
  private readonly logger = new Logger(GeminiAiService.name);
  private readonly client: GoogleGenAI;
  private readonly model: string;

  constructor(config: ConfigService) {
    this.client = new GoogleGenAI({
      apiKey: config.getOrThrow<string>("GEMINI_API_KEY"),
    });
    this.model = config.get<string>("GEMINI_MODEL", "gemini-2.5-flash");
  }

  async complete(input: CompletionInput): Promise<CompletionResult> {
    const started = Date.now();
    const response = await this.client.models.generateContent({
      model: this.model,
      contents: input.user,
      config: {
        systemInstruction: input.system,
        temperature: input.temperature ?? 0,
        maxOutputTokens: input.maxTokens,
        responseMimeType: "application/json",
      },
    });
    const usage = response.usageMetadata;
    this.logger.log(JSON.stringify({
      ms: Date.now() - started,
      inTok: usage?.promptTokenCount ?? 0,
      outTok: usage?.candidatesTokenCount ?? 0,
    }));
    return {
      text: response.text ?? "",
      promptTokens: usage?.promptTokenCount ?? 0,
      completionTokens: usage?.candidatesTokenCount ?? 0,
    };
  }

  async *stream(input: CompletionInput): AsyncGenerator<string> {
    const started = Date.now();
    const chunks = await this.client.models.generateContentStream({
      model: this.model,
      contents: input.user,
      config: {
        systemInstruction: input.system,
        temperature: input.temperature ?? 0.4,
        maxOutputTokens: input.maxTokens,
      },
    });
    for await (const chunk of chunks) {
      const piece = chunk.text;
      if (piece) yield piece;
    }
    this.logger.log(JSON.stringify({ ms: Date.now() - started, stream: true }));
  }
}
EOF

node <<'NODE'
const fs = require("node:fs");
const p = "src/ai/ai.module.ts";
let source = fs.readFileSync(p, "utf8");
if (!source.includes("GeminiAiService")) {
  source = source.replace(
    'import { OpenAiService } from "./openai-ai.service.js";',
    'import { OpenAiService } from "./openai-ai.service.js";\nimport { GeminiAiService } from "./gemini-ai.service.js";'
  );
  source = source.replace(
    'config.get<string>("AI_DRIVER", "fake") === "openai" ? new OpenAiService(config) : fake,',
    'config.get<string>("AI_DRIVER", "fake") === "openai"\n          ? new OpenAiService(config)\n          : config.get<string>("AI_DRIVER", "fake") === "gemini"\n            ? new GeminiAiService(config)\n            : fake,'
  );
}
fs.writeFileSync(p, source);

const vp = "src/config/validate-env.ts";
let env = fs.readFileSync(vp, "utf8");
env = env.replace(
  '["fake", "openai"].includes(String(aiDriver))',
  '["fake", "openai", "gemini"].includes(String(aiDriver))'
).replace(
  'AI_DRIVER must be fake or openai.',
  'AI_DRIVER must be fake, openai, or gemini.'
);
if (!env.includes('aiDriver === "gemini"')) {
  env = env.replace(
    '  return env;',
    '  if (aiDriver === "gemini") {\n    if (typeof env["GEMINI_API_KEY"] !== "string" || env["GEMINI_API_KEY"] === "") throw new Error("GEMINI_API_KEY is required when AI_DRIVER=gemini.");\n    if (typeof env["GEMINI_MODEL"] !== "string" || env["GEMINI_MODEL"] === "") throw new Error("GEMINI_MODEL is required when AI_DRIVER=gemini.");\n  }\n  return env;'
  );
}
fs.writeFileSync(vp, env);

const ep = ".env.example";
let example = fs.readFileSync(ep, "utf8");
if (!example.includes("GEMINI_API_KEY=")) {
  example += '\n# Gemini Developer API (recommended for this setup)\n# AI_DRIVER=gemini\n# GEMINI_API_KEY=\n# GEMINI_MODEL=gemini-2.5-flash\n';
}
fs.writeFileSync(ep, example);
NODE
echo "Gemini provider installed. Set GEMINI_API_KEY locally in .env; never commit it."

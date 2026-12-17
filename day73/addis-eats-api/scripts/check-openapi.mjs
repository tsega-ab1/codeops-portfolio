#!/usr/bin/env node
import { readFile } from "node:fs/promises";

const [committedPath, generatedPath] = process.argv.slice(2);
if (!committedPath || !generatedPath) {
  console.error("Usage: node scripts/check-openapi.mjs <committed-openapi.json> <generated-openapi.json>");
  process.exit(2);
}

async function readJson(path) {
  const raw = await readFile(path, "utf8");
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid JSON in ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonical(value[key])]),
    );
  }
  return value;
}

const committed = await readJson(committedPath);
const generated = await readJson(generatedPath);
const committedCanonical = JSON.stringify(canonical(committed));
const generatedCanonical = JSON.stringify(canonical(generated));

if (committedCanonical !== generatedCanonical) {
  const methods = new Set(["get", "post", "put", "patch", "delete"]);
  const operations = (spec) => Object.entries(spec.paths ?? {}).flatMap(([path, value]) =>
    Object.keys(value).filter((method) => methods.has(method)).map((method) => `${method.toUpperCase()} ${path}`),
  );
  const before = new Set(operations(committed));
  const after = new Set(operations(generated));
  const missing = [...after].filter((route) => !before.has(route));
  const stale = [...before].filter((route) => !after.has(route));
  const schemaBefore = new Set(Object.keys(committed.components?.schemas ?? {}));
  const schemaAfter = new Set(Object.keys(generated.components?.schemas ?? {}));
  const missingSchemas = [...schemaAfter].filter((name) => !schemaBefore.has(name));
  const staleSchemas = [...schemaBefore].filter((name) => !schemaAfter.has(name));

  console.error("OpenAPI snapshot does not match the generated application contract.");
  console.error(`Committed operations: ${before.size}; generated operations: ${after.size}`);
  if (missing.length) console.error("Missing operations:\n" + missing.map((v) => `  + ${v}`).join("\n"));
  if (stale.length) console.error("Stale operations:\n" + stale.map((v) => `  - ${v}`).join("\n"));
  if (missingSchemas.length) console.error("Missing schemas:\n" + missingSchemas.map((v) => `  + ${v}`).join("\n"));
  if (staleSchemas.length) console.error("Stale schemas:\n" + staleSchemas.map((v) => `  - ${v}`).join("\n"));
  process.exit(1);
}

const operationCount = Object.values(generated.paths ?? {}).reduce(
  (sum, path) => sum + Object.keys(path).filter((method) => ["get", "post", "put", "patch", "delete"].includes(method)).length,
  0,
);
console.log(`PASS: committed OpenAPI contract matches generated output (${operationCount} operations, ${Object.keys(generated.components?.schemas ?? {}).length} schemas).`);

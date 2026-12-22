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

function canonical(value, propertyName = "") {
  if (Array.isArray(value)) {
    const normalized = value.map((item) => canonical(item));
    // OpenAPI parameter order and required-field order are not semantically meaningful.
    if (propertyName === "parameters") {
      return normalized.sort((a, b) => `${a.in ?? ""}:${a.name ?? ""}`.localeCompare(`${b.in ?? ""}:${b.name ?? ""}`));
    }
    if (propertyName === "required") return normalized.sort();
    return normalized;
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonical(value[key], key)]),
    );
  }
  return value;
}

const committed = await readJson(committedPath);
const generated = await readJson(generatedPath);
const committedCanonical = JSON.stringify(canonical(committed));
const generatedCanonical = JSON.stringify(canonical(generated));

if (committedCanonical !== generatedCanonical) {
  const differences = [];
  function compare(a, b, path = "$") {
    if (differences.length >= 80) return;
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b)) {
        differences.push({ path, committed: a, generated: b });
        return;
      }
      if (a.length !== b.length) differences.push({ path: path + ".length", committed: a.length, generated: b.length });
      for (let i = 0; i < Math.min(a.length, b.length); i++) compare(a[i], b[i], `${path}[${i}]`);
      return;
    }
    const objectA = a !== null && typeof a === "object";
    const objectB = b !== null && typeof b === "object";
    if (objectA || objectB) {
      if (!objectA || !objectB) {
        differences.push({ path, committed: a, generated: b });
        return;
      }
      const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
      for (const key of keys) {
        if (!(key in a) || !(key in b)) {
          differences.push({ path: `${path}.${key}`, committed: key in a ? a[key] : "<missing>", generated: key in b ? b[key] : "<missing>" });
        } else compare(a[key], b[key], `${path}.${key}`);
        if (differences.length >= 80) return;
      }
      return;
    }
    if (a !== b) differences.push({ path, committed: a, generated: b });
  }
  compare(canonical(committed), canonical(generated));
  console.error("First semantic differences:");
  for (const difference of differences) {
    console.error(JSON.stringify(difference));
  }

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

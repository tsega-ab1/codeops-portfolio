import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = process.cwd();
const sourceRoot = resolve(root, "src");
const collectionPath = resolve(root, "postman/addis-eats.postman_collection.json");

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

if (!readdirSync(root).includes("src")) {
  throw new Error("Run this command from day68/addis-eats-api (the directory containing src/).");
}

const sourceFiles = walk(sourceRoot).filter((path) => /\.tsx?$/.test(path));
const source = sourceFiles.map((path) => ({
  path: relative(root, path).replaceAll("\\", "/"),
  text: readFileSync(path, "utf8"),
}));

function scan(label, regex, include = () => true) {
  const files = [];
  let count = 0;
  for (const file of source) {
    if (!include(file.path)) continue;
    const matches = file.text.match(regex);
    if (matches && matches.length > 0) {
      count += matches.length;
      files.push(file.path);
    }
  }
  return { label, count, files };
}

function flatten(items, out = []) {
  for (const item of items || []) {
    if (Array.isArray(item.item)) flatten(item.item, out);
    else out.push(item);
  }
  return out;
}

const moduleFiles = source.filter((file) => file.path.endsWith(".module.ts"));
let moduleImportReferences = 0;
for (const file of moduleFiles) {
  const block = file.text.match(/imports\s*:\s*\[([\s\S]*?)\]/)?.[1] || "";
  const refs = block.match(/\b[A-Z][A-Za-z0-9]*Module\b/g);
  moduleImportReferences += refs ? refs.length : 0;
}

let requestCount = 0;
let expectedRefusals = 0;
let scriptSyntaxErrors = 0;
const syntaxErrorNames = [];
try {
  const collection = JSON.parse(readFileSync(collectionPath, "utf8"));
  const requests = flatten(collection.item);
  requestCount = requests.length;
  expectedRefusals = requests.filter((item) =>
    String(item.request?.description || "").includes("[expected refusal]"),
  ).length;

  for (const item of requests) {
    for (const event of item.event || []) {
      if (event.listen !== "test" && event.listen !== "prerequest") continue;
      const script = (event.script?.exec || []).join("\n");
      try {
        new Function(script);
      } catch (error) {
        scriptSyntaxErrors += 1;
        syntaxErrorNames.push(item.name + ": " + error.message);
      }
    }
  }
} catch (error) {
  scriptSyntaxErrors = 1;
  syntaxErrorNames.push("Could not read the Postman collection: " + error.message);
}

const checks = [
  scan("process.env outside src/config", /\bprocess\.env\b/g, (path) => !path.startsWith("src/config/")),
  scan("localhost / loopback literals", /\b(?:localhost|127\.0\.0\.1)\b/gi),
  scan("TODO / FIXME / XXX", /\b(?:TODO|FIXME|XXX)\b/g),
  scan("console.log calls", /\bconsole\.log\s*\(/g),
  scan("ApiKeyGuard references", /\bApiKeyGuard\b/g),
  scan("forwardRef references", /\bforwardRef\b/g),
  scan("ForbiddenException references", /\bForbiddenException\b/g),
  scan("NotFoundException references", /\bNotFoundException\b/g),
  scan("HttpException outside common/filters", /\bHttpException\b/g, (path) => !path.startsWith("src/common/filters/")),
  scan("money-format candidates (santim, /100, toFixed(2))", /\bsantim\b|\/\s*100\b|\.toFixed\s*\(\s*2\s*\)/gi),
  {
    label: "Nest module files / module-import references",
    count: moduleFiles.length,
    detail: moduleImportReferences + " module import references",
    files: moduleFiles.map((file) => file.path),
  },
  {
    label: "Postman script syntax errors",
    count: scriptSyntaxErrors,
    detail: requestCount + " requests; " + expectedRefusals + " expected refusals",
    files: syntaxErrorNames,
  },
];

const lines = [
  "# Integration audit results",
  "",
  "Generated: " + new Date().toISOString(),
  "",
  "Source TypeScript files scanned: **" + source.length + "**",
  "",
  "| # | Check | Count | Files / detail |",
  "|---:|---|---:|---|",
];

checks.forEach((check, index) => {
  const detail = check.detail || (check.files.slice(0, 8).join(", ") || "—");
  lines.push("| " + (index + 1) + " | " + check.label + " | " + check.count + " | " + detail + " |");
});

lines.push("", "A non-zero count is a review candidate, not automatically a defect. Read the matching code before changing it.", "");
const report = lines.join("\n");
console.log(report);

if (process.argv.includes("--write")) {
  const output = resolve(root, "AUDIT-RESULTS.md");
  writeFileSync(output, report);
  console.log("Wrote " + relative(root, output));
}

if (scriptSyntaxErrors > 0) process.exitCode = 1;

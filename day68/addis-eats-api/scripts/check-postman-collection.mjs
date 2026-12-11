import { readFileSync } from "node:fs";

const collection = JSON.parse(readFileSync("postman/addis-eats.postman_collection.json", "utf8"));
function flatten(items, result = []) {
  for (const item of items ?? []) {
    if (Array.isArray(item.item)) flatten(item.item, result);
    else result.push(item);
  }
  return result;
}
const requests = flatten(collection.item);
const missingTests = requests.filter(item => !(item.event ?? []).some(event => event.listen === "test"));
const refusals = requests.filter(item => String(item.request?.description ?? "").includes("[expected refusal]"));
const raw = JSON.stringify(collection);
if (!String(collection.info?.schema ?? "").includes("v2.1.0")) throw new Error("Collection must use Postman v2.1.");
if (requests.length < 30) throw new Error(`Expected at least 30 requests; found ${requests.length}.`);
if (missingTests.length) throw new Error("Requests without test scripts: " + missingTests.map(item => item.name).join(", "));
if (refusals.length * 2 < requests.length) throw new Error(`At least half of requests must be expected refusals; found ${refusals.length}/${requests.length}.`);
if (/eyJ[a-zA-Z0-9_-]{10,}\./.test(raw)) throw new Error("A JWT-like credential appears in the collection.");
for (const file of ["postman/local.postman_environment.example.json", "postman/staging.postman_environment.example.json"]) {
  const env = JSON.parse(readFileSync(file, "utf8"));
  for (const value of env.values ?? []) {
    if (/password|token|api.?key/i.test(value.key) && value.value) throw new Error(`Environment template ${file} has a non-empty sensitive value: ${value.key}`);
  }
}
console.log(`Postman structure OK: ${requests.length} requests; ${refusals.length} expected refusals; every request has tests.`);

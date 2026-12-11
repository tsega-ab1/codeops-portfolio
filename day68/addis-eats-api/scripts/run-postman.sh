#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")/.."

if ! command -v newman >/dev/null 2>&1; then
  echo "Newman is not installed. Run: npm install -g newman newman-reporter-htmlextra" >&2
  exit 127
fi
if [[ ! -f postman/local.postman_environment.json ]]; then
  echo "Missing local Postman environment. Copy postman/local.postman_environment.example.json first." >&2
  exit 2
fi
if [[ -z "${TEST_PASSWORD:-}" ]]; then
  echo "Set TEST_PASSWORD to the same value as the local SEED_PASSWORD before running." >&2
  exit 2
fi

# Create a short-lived environment file so the secret is not placed in Newman command-line arguments.
# JSON.stringify makes quotes, backslashes and control characters safe inside the collection's raw JSON body.
TEMP_ENVIRONMENT="$(mktemp "${TMPDIR:-/tmp}/addis-eats-postman.XXXXXX")"
cleanup() {
  rm -f "$TEMP_ENVIRONMENT"
}
trap cleanup EXIT

node - "$TEMP_ENVIRONMENT" <<'NODE'
const fs = require("node:fs");
const target = process.argv[2];
const source = "postman/local.postman_environment.json";
const environment = JSON.parse(fs.readFileSync(source, "utf8"));

environment.values = (environment.values ?? []).filter(
  (entry) => entry.key !== "seedPasswordJson",
);
environment.values.push({
  key: "seedPasswordJson",
  value: JSON.stringify(process.env.TEST_PASSWORD),
  enabled: true,
  type: "default",
});

fs.writeFileSync(target, JSON.stringify(environment, null, 2) + "\n", { mode: 0o600 });
NODE

mkdir -p reports
newman run postman/addis-eats.postman_collection.json \
  --environment "$TEMP_ENVIRONMENT" \
  --delay-request 250 \
  --reporters cli,htmlextra \
  --reporter-htmlextra-export reports/api-tests.html

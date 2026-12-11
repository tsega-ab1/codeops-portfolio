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

mkdir -p reports
newman run postman/addis-eats.postman_collection.json \
  --environment postman/local.postman_environment.json \
  --env-var "seedPassword=${TEST_PASSWORD}" \
  --delay-request 250 \
  --reporters cli,htmlextra \
  --reporter-htmlextra-export reports/api-tests.html

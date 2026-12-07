#!/usr/bin/env bash
# Run from repository root: bash day67/setup-day67.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
[ -d day66/addis-eats-api ] || { echo "Missing day66/addis-eats-api. Complete Day 66 first."; exit 1; }
if [ ! -d day67/addis-eats-api/src ]; then
  mkdir -p day67/addis-eats-api
  cp -a day66/addis-eats-api/. day67/addis-eats-api/
fi
# Prompt fixtures are authored in the Day 67 overlay and copied into the Day 67 API snapshot.
mkdir -p day67/addis-eats-api/prompts
cd day67/addis-eats-api
bash day67-ai.sh
bash day67-streaming.sh
bash day67-hardening.sh
bash day67-gemini.sh
echo
echo "Day 67 source has been applied to day67/addis-eats-api."
echo "Next: npm install; set AI_DRIVER=fake in .env; npm run build; npm test."

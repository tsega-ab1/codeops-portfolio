#!/usr/bin/env bash
# The Day 67 AI matrix: it builds the app and starts its OWN servers (ports 3091 to 3098), one for each way a provider can behave, plus a
# mock provider on 3099. Nothing leaves your machine and no key is needed.   Usage:  bash ai-matrix.sh
cd "$(dirname "$0")" || exit 1
[ -f .env ] || { echo "No .env here: copy .env.example and fill it in."; exit 1; }
echo "building..."; npx nest build > /dev/null || { echo "build failed"; exit 1; }
set -a; . ./.env; set +a
for var in MAIL_DRIVER MAIL_DELAY_MS MAIL_OUT_DIR NODE_ENV AI_DRIVER AI_FAKE_MODE AI_FAKE_DELAY_MS AI_FAKE_STREAM_DELAY_MS OPENAI_API_KEY OPENAI_MODEL OPENAI_BASE_URL; do unset "$var"; done

DIR=$(mktemp -d); PIDS=()
trap 'for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null; done; rm -rf "$DIR"' EXIT
COMMON=(MAIL_DRIVER=console "MAIL_OUT_DIR=$DIR/mail" THROTTLE_STRICT_LIMIT=10000 THROTTLE_REGISTER_LIMIT=10000 THROTTLE_SUPPORT_LIMIT=10000)
start() { local name=$1 port=$2; shift 2; env PORT="$port" "${COMMON[@]}" "$@" node dist/main.js > "$DIR/$name.log" 2>&1 & PIDS+=($!); }

start A 3091 AI_FAKE_DELAY_MS=1200 AI_FAKE_STREAM_DELAY_MS=40 AI_DRAFTS_PER_HOUR=3
start B 3092 AI_FAKE_MODE=nonjson
start C 3093 AI_FAKE_MODE=invented
start D 3094 AI_FAKE_MODE=error
start E 3095 AI_FAKE_MODE=hang AI_TIMEOUT_MS=1000
start F 3096 AI_DAILY_TOKEN_BUDGET=100
start H 3098 AI_DRIVER=openai OPENAI_API_KEY=test-key OPENAI_MODEL=mock-model OPENAI_BASE_URL=http://127.0.0.1:3099/v1 AI_TIMEOUT_MS=1500

for port in 3091 3092 3093 3094 3095 3096 3098; do
  for _ in $(seq 1 60); do curl -s -o /dev/null "http://localhost:$port/api/v1/health" && break; sleep 0.5; done
  curl -s -o /dev/null "http://localhost:$port/api/v1/health" || { echo "the server on $port did not start:"; tail -5 "$DIR"/*.log; exit 1; }
done

LOG_A="$DIR/A.log" LOG_B="$DIR/B.log" LOG_C="$DIR/C.log" LOG_D="$DIR/D.log" LOG_E="$DIR/E.log" LOG_F="$DIR/F.log" LOG_H="$DIR/H.log" node scripts/ai-matrix.mjs

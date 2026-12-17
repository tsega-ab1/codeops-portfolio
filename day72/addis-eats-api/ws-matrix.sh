#!/usr/bin/env bash
# The Day 66 WebSocket matrix: real Socket.IO clients against a real server. It builds the app and starts its OWN copy on port 3071
# (a fresh server each run, because the scenarios move seeded orders), so you do not need your dev server for it.
# Usage:  bash ws-matrix.sh
cd "$(dirname "$0")" || exit 1
[ -f .env ] || { echo "No .env here: copy .env.example and fill it in."; exit 1; }
echo "building..."; npx nest build > /dev/null || { echo "build failed"; exit 1; }
set -a; . ./.env; set +a
for var in MAIL_DRIVER MAIL_DELAY_MS MAIL_OUT_DIR NODE_ENV; do unset "$var"; done

OUT=$(mktemp -d); LOG=$(mktemp)
trap 'kill $PID 2>/dev/null; rm -rf "$OUT" "$LOG"' EXIT
env PORT=3071 MAIL_DRIVER=console MAIL_OUT_DIR="$OUT" THROTTLE_STRICT_LIMIT=10000 THROTTLE_REGISTER_LIMIT=10000 node dist/main.js > "$LOG" 2>&1 &
PID=$!
for _ in $(seq 1 40); do curl -s -o /dev/null http://localhost:3071/api/v1/health && break; sleep 0.5; done
curl -s -o /dev/null http://localhost:3071/api/v1/health || { echo "the server did not start:"; tail -5 "$LOG"; exit 1; }

BASE=http://localhost:3071 LOGFILE="$LOG" node scripts/ws-matrix.mjs

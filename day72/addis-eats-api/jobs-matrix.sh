#!/usr/bin/env bash
# Day 68 matrix: eight scenarios against a RUNNING server (and Redis). Usage:
#
#   MODE normal   - start the server like this, then:   bash jobs-matrix.sh normal
#       UPLOAD_DIR=./tmp/uploads-d68 npm run start:dev
#   MODE broken   - the mailer always fails; retries are quick (0.5, 1, 2, 4 s):   bash jobs-matrix.sh broken
#       MAIL_DRIVER=broken QUEUE_BACKOFF_MS=500 npm run start:dev
#
#   Scenario 8 (kill the API mid-backoff) cannot be scripted from inside the thing being killed: bash jobs-matrix.sh durability
BASE="${BASE:-http://localhost:3000/api/v1}"
cd "$(dirname "$0")" || exit 1
MODE="${1:-normal}"
pass=0; fail=0
ok() { pass=$((pass + 1)); printf 'PASS  %s\n' "$1"; }
bad() { fail=$((fail + 1)); printf 'FAIL  %s\n' "$1"; }
json() { node -p "try { const j = JSON.parse(require('fs').readFileSync(0, 'utf8')); $1 } catch { '' }"; }

SEED=$(grep -E '^SEED_PASSWORD=' .env 2>/dev/null | cut -d= -f2-)
TOKEN=$(curl -s -X POST "$BASE/auth/login" -H 'Content-Type: application/json' -d "{\"email\":\"staff@example.et\",\"password\":\"$SEED\"}" | json 'j.accessToken')
[ -n "$TOKEN" ] || { echo "could not log in: is the server running, and is SEED_PASSWORD in .env?"; exit 1; }
MAILDIR="${MAIL_OUT_DIR:-tmp/mail}"
stat() { node scripts/jobs-tool.mjs stats | json "$1"; } # e.g. stat 'j.notifications.failed'
mails_for() { ls "$MAILDIR" 2>/dev/null | grep -c "order-confirmed_$1\." || true; }

place_order() { # prints: <id> <http code> <seconds>
  local out code secs body
  out=$(curl -s -w $'\n%{http_code}\n%{time_total}' -X POST "$BASE/orders" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' --data @bad-requests/00-control-valid-order.json)
  secs=${out##*$'\n'}; out=${out%$'\n'*}; code=${out##*$'\n'}; body=${out%$'\n'*}
  echo "$(printf '%s' "$body" | json 'j.id') $code $secs"
}
under() { awk -v t="$1" -v max="$2" 'BEGIN { exit !(t < max) }'; }
over() { awk -v t="$1" -v min="$2" 'BEGIN { exit !(t > min) }'; }

scenario_lag() {
  echo "-- 1. a blocking route stalls /health; the same work on a worker thread does not"
  local blocked free
  blocked=$( (curl -s -o /dev/null "$BASE/demo/block?ms=1500" >/dev/null 2>&1 &) ; sleep 0.3; curl -s -o /dev/null -w '%{time_total}' "$BASE/health")
  sleep 1.5
  free=$( (curl -s -o /dev/null "$BASE/demo/block-worker?ms=1500" >/dev/null 2>&1 &) ; sleep 0.3; curl -s -o /dev/null -w '%{time_total}' "$BASE/health")
  sleep 1.5
  over "$blocked" 0.8 && ok "1a /health took ${blocked}s while the loop was blocked" || bad "1a /health took ${blocked}s: expected the loop to be blocked (over 0.8s)"
  under "$free" 0.3 && ok "1b /health took ${free}s while the worker computed" || bad "1b /health took ${free}s: expected the loop to stay free (under 0.3s)"
  echo "      and in the server log:  loopP99Ms spikes after 1a, stays flat after 1b"
}

scenario_order() {
  echo "-- 2. an order returns at once, and the confirmation arrives from the worker"
  read -r id code secs <<< "$(place_order)"
  ORDER_ID="$id"
  [ "$code" = "201" ] && ok "2a POST /orders -> 201 (id $id)" || { bad "2a POST /orders -> $code"; return; }
  under "$secs" 0.5 && ok "2b the request took ${secs}s" || bad "2b the request took ${secs}s"
  local n=0; for _ in $(seq 1 20); do n=$(mails_for "$id"); [ "$n" -ge 1 ] && break; sleep 0.5; done
  [ "$n" = "1" ] && ok "2c one file in $MAILDIR for order $id" || bad "2c $n files in $MAILDIR for order $id (expected 1)"
}

scenario_duplicate() {
  echo "-- 3. the same job twice sends one email (the marked criterion)"
  [ -n "$ORDER_ID" ] || { bad "3 needs scenario 2 first"; return; }
  node scripts/jobs-tool.mjs dup "$ORDER_ID" > /dev/null
  sleep 3
  local n; n=$(mails_for "$ORDER_ID")
  [ "$n" = "1" ] && ok "3 a duplicate job for order $ORDER_ID produced no second email" || bad "3 order $ORDER_ID has $n emails"
}

scenario_triage() {
  echo "-- 4. a support message returns PENDING at once and is classified by the worker"
  local out id status="PENDING"
  out=$(curl -s -X POST "$BASE/support-messages" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"text":"My food never arrived and I was charged twice"}')
  id=$(printf '%s' "$out" | json 'j.id')
  [ "$(printf '%s' "$out" | json 'j.triageStatus')" = "PENDING" ] && ok "4a created as PENDING (id $id)" || bad "4a not PENDING: $out"
  for _ in $(seq 1 40); do
    status=$(curl -s "$BASE/support-messages/$id" -H "Authorization: Bearer $TOKEN" | json 'j.triageStatus')
    [ "$status" != "PENDING" ] && break; sleep 0.5
  done
  case "$status" in CLASSIFIED | FALLBACK) ok "4b became $status";; *) bad "4b still $status after 20s";; esac
}

scenario_sweep() {
  echo "-- 5. the sweep deletes an old orphan, spares a young one, and runs in the worker"
  local dir="${UPLOAD_DIR:-}"
  [ -n "$dir" ] || { bad "5 set UPLOAD_DIR to the same folder the server uses (see the top of this file)"; return; }
  mkdir -p "$dir/dishes"
  local old="$dir/dishes/orphan-old-d68.webp" young="$dir/dishes/orphan-young-d68.webp"
  echo x > "$old"; touch -d '3 hours ago' "$old"
  echo x > "$young"
  node scripts/jobs-tool.mjs sweep > /dev/null
  for _ in $(seq 1 20); do [ ! -e "$old" ] && break; sleep 0.5; done
  [ ! -e "$old" ] && ok "5a the 3-hour-old orphan was deleted" || bad "5a the old orphan is still there (is the server running with the same UPLOAD_DIR? did it REFUSE: see the log)"
  [ -e "$young" ] && ok "5b the fresh file was spared (grace period)" || bad "5b the fresh file was deleted"
  rm -f "$young"
}

scenario_clean() {
  echo "-- 6. nothing is stuck"
  [ "$(stat 'j.notifications.failed')" = "0" ] && ok "6a no failed notification jobs" || bad "6a failed notification jobs exist: npm run jobs:failed"
  [ "$(stat 'j.notifications.waiting + j.notifications.active')" = "0" ] && ok "6b nothing waiting" || bad "6b jobs are still waiting or active"
}

scenario_broken() {
  echo "-- 7. a broken mailer: five attempts with backoff, then the failed set (not a lost log line)"
  local before after; before=$(stat 'j.notifications.failed')
  read -r id code secs <<< "$(place_order)"
  [ "$code" = "201" ] && ok "7a the order still succeeded ($code): a mail outage does not fail an order" || bad "7a POST /orders -> $code"
  for _ in $(seq 1 60); do after=$(stat 'j.notifications.failed'); [ "$after" -gt "$before" ] && break; sleep 0.5; done
  [ "$after" -gt "$before" ] && ok "7b the job ended in the failed set after its retries" || bad "7b no failed job appeared within 30s"
  echo "      the log shows: attempts 1 of 5, 2 of 5, ... 'job FAILED for good'    inspect: npm run jobs:failed"
}

case "$MODE" in
  normal) scenario_lag; scenario_order; scenario_duplicate; scenario_triage; scenario_sweep; scenario_clean ;;
  broken) scenario_broken ;;
  durability)
    cat << 'TXT'
-- 8. a job survives a restart. By hand, with the server started as:  MAIL_DRIVER=broken QUEUE_BACKOFF_MS=8000 npm run start:dev
   1  place an order            (bash -c 'source jobs-matrix.sh >/dev/null' is not needed: use requests.http or the curl in this file)
   2  watch the log for "job failed, will retry ... of 5"   (the job is now WAITING in Redis for its next attempt)
   3  kill the server: Ctrl+C is graceful, kill -9 is the real test:   pkill -9 -f "nest start"   (and the node child)
   4  node scripts/jobs-tool.mjs stats      -> notifications.delayed is 1. The job is not gone.
   5  start the server again with MAIL_DRIVER=console:   npm run start:dev
   6  the job resumes by itself, the email file appears in tmp/mail, and the failed set stays empty.
TXT
    exit 0 ;;
  *) echo "usage: bash jobs-matrix.sh normal|broken|durability"; exit 2 ;;
esac
echo; echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]

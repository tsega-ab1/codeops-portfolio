#!/usr/bin/env bash
# The Day 65 mail matrix. It builds the app and starts its OWN copies on ports 3061 and 3062, so it can slow a mailer down and
# break one on purpose. Nothing is ever sent anywhere: the console mailer writes files to a temporary folder.
# Usage:  bash mail-matrix.sh
cd "$(dirname "$0")" || exit 1
[ -f .env ] || { echo "No .env here: copy .env.example and fill it in."; exit 1; }
echo "building..."; npx nest build > /dev/null || { echo "build failed"; exit 1; }
set -a; . ./.env; set +a
for var in MAIL_DRIVER MAIL_DELAY_MS MAIL_OUT_DIR NODE_ENV; do unset "$var"; done

OUT=$(mktemp -d); LOGA=$(mktemp); LOGB=$(mktemp); PIDS=()
cleanup() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null; done; rm -rf "$OUT" "$LOGA" "$LOGB"; }
trap cleanup EXIT
pass=0; fail=0
ok()  { pass=$((pass + 1)); printf 'PASS  %s\n' "$1"; }
bad() { fail=$((fail + 1)); printf 'FAIL  %s   (%s)\n' "$1" "$2"; }

start() { local port=$1 log=$2; shift 2; env PORT="$port" "$@" node dist/main.js > "$log" 2>&1 & PIDS+=($!); }
wait_up() { for _ in $(seq 1 40); do curl -s -o /dev/null "http://localhost:$1/api/v1/health" && return 0; sleep 0.5; done; return 1; }
json() { node -p "const j=JSON.parse(require('fs').readFileSync(0,'utf8')); $1" 2>/dev/null; }
login() { curl -s -X POST "$1/auth/login" -H 'Content-Type: application/json' -d "{\"email\":\"almaz@example.et\",\"password\":\"$SEED_PASSWORD\"}" | json 'j.accessToken'; }
etb() { node -p "const n=$1; Math.floor(n/100).toLocaleString('en-US')+'.'+String(n%100).padStart(2,'0')+' ETB'"; }

# A: the console mailer, made SLOW (1.5 s) so we can see that orders do not wait for it.  B: a mailer that always fails.
start 3061 "$LOGA" MAIL_DRIVER=console MAIL_DELAY_MS=1500 MAIL_OUT_DIR="$OUT" THROTTLE_STRICT_LIMIT=10000
start 3062 "$LOGB" MAIL_DRIVER=broken MAIL_OUT_DIR="$OUT/broken" THROTTLE_STRICT_LIMIT=10000
wait_up 3061 && wait_up 3062 || { echo "the servers did not start: see $LOGA and $LOGB"; cat "$LOGA" | tail -5; exit 1; }
A=http://localhost:3061/api/v1; B=http://localhost:3062/api/v1

echo "--- the confirmation (a slow mailer, to prove orders do not wait for it)"
TOKEN=$(login $A)
RNAME=$(curl -s $A/restaurants/1 | json 'j.name'); DISH=$(curl -s $A/restaurants/1/dishes | json 'j.items[0].id'); DNAME=$(curl -s $A/restaurants/1/dishes | json 'j.items[0].name')
BODY="{\"customer\":\"Almaz Bekele\",\"area\":\"Bole\",\"restaurantId\":1,\"paymentMethod\":\"CASH\",\"lines\":[{\"dishId\":$DISH,\"quantity\":2}]}"
RESP=$(curl -s -o /tmp/d65.order -w '%{http_code} %{time_total}' -X POST $A/orders -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "$BODY")
CODE=${RESP%% *}; SECS=${RESP##* }; ORDER=$(cat /tmp/d65.order); ID=$(printf '%s' "$ORDER" | json 'j.id'); TOTAL=$(printf '%s' "$ORDER" | json 'j.totalSantim')
[ "$CODE" = 201 ] && ok "1  POST /orders -> 201" || bad "1  POST /orders" "$CODE $ORDER"
node -e "process.exit(Number(process.argv[1]) < 1.0 ? 0 : 1)" "$SECS" && ok "2  the response took ${SECS}s while the mailer takes 1.5 s: mail is OFF the request path" || bad "2  the response waited for the mailer" "${SECS}s"
[ -z "$(ls "$OUT" 2>/dev/null | grep -v broken)" ] && ok "   ...and no email file exists yet (the send is still in progress)" || bad "email file already there" "$(ls "$OUT")"

for _ in $(seq 1 24); do ls "$OUT"/*order-confirmed_${ID}.html > /dev/null 2>&1 && break; sleep 0.5; done
HTML=$(ls "$OUT"/*order-confirmed_${ID}.html 2>/dev/null | head -1); TEXT=$(ls "$OUT"/*order-confirmed_${ID}.txt 2>/dev/null | head -1)
[ -n "$HTML" ] && [ -n "$TEXT" ] && ok "3  the .html and the .txt were written once the send finished" || bad "3  no email files" "$(ls "$OUT")"
TOTAL_TXT=$(etb "$TOTAL"); LINE_TXT=$(etb $((TOTAL)))
fact() { # fact FILE TEXT...
  local file=$1; shift; for f in "$@"; do grep -qF -- "$f" "$file" || { echo "$f"; return 1; }; done
}
MISSING=$(fact "$HTML" "$RNAME" "Order #$ID" "Delivering to Bole" "http://localhost:5173/orders/$ID" "$DNAME" "$TOTAL_TXT") && ok "4  the HTML carries the restaurant, the dish, the total ($TOTAL_TXT), the area, the order number and the link" || bad "4  HTML is missing a fact" "$MISSING"
MISSING=$(fact "$TEXT" "$RNAME" "Order #$ID" "Delivering to Bole" "http://localhost:5173/orders/$ID" "2 x $DNAME" "Total: $TOTAL_TXT") && ok "5  the plain-text version carries every one of them too" || bad "5  text is missing a fact" "$MISSING"
[ "$(ls "$OUT"/*order-confirmed_${ID}.html 2>/dev/null | wc -l | tr -d ' ')" = 1 ] && ok "6  exactly ONE confirmation for the order" || bad "6  more than one file" "$(ls "$OUT")"

echo "--- what the log says (criterion 3)"
grep -q 'to=alm\*\*\*@example.et' "$LOGA" && ok "7  the send is logged to a MASKED address (alm***@example.et)" || bad "7  no masked send line" "$(grep -c Mail "$LOGA") Mail lines"
grep -qE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' "$LOGA" && bad "8  a full email address is in the log" "$(grep -oE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' "$LOGA" | head -3 | tr '\n' ' ')" || ok "8  no log line contains a full email address"
SUBJECT=$(grep -o 'subject=\\"[^"]*' "$LOGA" | head -1)
printf '%s' "$SUBJECT" | grep -qF "$RNAME" && printf '%s' "$SUBJECT" | grep -qF "$TOTAL_TXT" && ok "9  the subject names the restaurant and the total (readable on a lock screen)" || bad "9  subject" "$SUBJECT"
grep -q '"msg":"confirmation sent"' "$LOGA" && ok "10 the log says the confirmation was sent, with ids only" || bad "10 no 'confirmation sent' line" ""

echo "--- a mail outage (a mailer that always fails)"
TOKENB=$(login $B)
RESP=$(curl -s -o /tmp/d65.orderb -w '%{http_code}' -X POST $B/orders -H "Authorization: Bearer $TOKENB" -H 'Content-Type: application/json' -d "$BODY"); IDB=$(json 'j.id' < /tmp/d65.orderb)
[ "$RESP" = 201 ] && ok "11 with the broken mailer, POST /orders still returns 201" || bad "11 POST /orders" "$RESP $(cat /tmp/d65.orderb)"
sleep 1
grep -q "confirmation failed for order $IDB" "$LOGB" && ok "12 ...and the failure is a log line: 'confirmation failed for order $IDB'" || bad "12 no failure line" "$(tail -3 "$LOGB" | cut -c1-200)"
[ "$(curl -s -o /dev/null -w '%{http_code}' $B/health)" = 200 ] && ok "13 the API is still up (no unhandled rejection took the process down)" || bad "13 the API is down" ""
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST $B/orders -H "Authorization: Bearer $TOKENB" -H 'Content-Type: application/json' -d "$BODY")" = 201 ] && ok "14 and it keeps accepting orders" || bad "14 second order" ""
grep -qE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' "$LOGB" && bad "15 a full address is in the failure log" "" || ok "15 the failure log has no full address either"

echo "--- settings that must be right at startup, not at the first email"
refuses() { # refuses MESSAGE VAR=value...
  local want=$1; shift; local out; out=$(env "$@" PORT=3065 timeout 15 node dist/main.js 2>&1 | head -c 4000)
  printf '%s' "$out" | grep -qF -- "$want"
}
refuses "MAIL_DRIVER=broken is not allowed in production" NODE_ENV=production MAIL_DRIVER=broken && ok "16 the broken mailer is refused in production" || bad "16 broken mailer in production" ""
refuses "SMTP_HOST is required" NODE_ENV=production && ok "17 production without SMTP settings stops at startup, not at the first order" || bad "17 production without SMTP" ""
refuses "never a free mailbox provider" NODE_ENV=production SMTP_HOST=h SMTP_PORT=465 SMTP_USER=u SMTP_PASS=p MAIL_FROM=orders@gmail.com && ok "18 a From address at gmail.com is refused (it would fail DMARC)" || bad "18 gmail From" ""
grep -qx 'tmp/' .gitignore && ok "19 ./tmp is in .gitignore (the rendered emails hold customers' names and orders)" || bad "19 .gitignore" ""

echo; echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]

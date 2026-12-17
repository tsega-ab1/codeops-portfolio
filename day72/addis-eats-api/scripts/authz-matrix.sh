#!/usr/bin/env bash
# Day 73 — executable route/role authorization matrix.
# Run against YOUR OWN local Addis Eats API after starting Redis and the app:
#   TEST_PASSWORD="$SEED_PASSWORD" bash scripts/authz-matrix.sh
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source ./.env
  set +a
fi

BASE_URL="${BASE_URL:-http://127.0.0.1:3000/api/v1}"
PASSWORD="${TEST_PASSWORD:-${SEED_PASSWORD:-}}"
if [[ -z "$PASSWORD" ]]; then
  echo "Set TEST_PASSWORD or SEED_PASSWORD (the development seed password)." >&2
  exit 2
fi

TMP_DIR="$(mktemp -d)"
cleanup() { rm -rf "$TMP_DIR"; }
trap cleanup EXIT
BODY_FILE="$TMP_DIR/body.json"
FAILURES=0
CHECKS=0

login_token() {
  local email="$1"
  local response
  response="$(curl -fsS -H "Content-Type: application/json" \
    --data "$(node -e 'process.stdout.write(JSON.stringify({email:process.argv[1],password:process.argv[2]}))' "$email" "$PASSWORD")" \
    "$BASE_URL/auth/login")"
  node -e 'const x=JSON.parse(process.argv[1]); if(!x.accessToken) process.exit(1); process.stdout.write(x.accessToken)' "$response"
}

CUSTOMER="$(login_token almaz@example.et)"
COURIER="$(login_token kebede@example.et)"
RESTAURANT="$(login_token abyssinia@example.et)"
STAFF="$(login_token staff@example.et)"

declare -A TOKENS=(
  [customer]="$CUSTOMER"
  [courier]="$COURIER"
  [restaurant]="$RESTAURANT"
  [staff]="$STAFF"
  [none]=""
)

check() {
  local method="$1" path="$2" role="$3" expected="$4" body="${5-}" capture="${6-}"
  local token="${TOKENS[$role]}" code
  local args=(-sS -o "$BODY_FILE" -w "%{http_code}" -X "$method")
  if [[ -n "$token" ]]; then args+=(-H "Authorization: Bearer $token"); fi
  if [[ -n "$body" ]]; then args+=(-H "Content-Type: application/json" --data "$body"); fi

  code="$(curl "${args[@]}" "$BASE_URL$path")"
  CHECKS=$((CHECKS + 1))
  if [[ "$code" == "$expected" ]]; then
    printf 'PASS  %-6s %-42s as %-10s -> %s\n' "$method" "$path" "$role" "$code"
  else
    printf 'FAIL  %-6s %-42s as %-10s -> %s (expected %s)\n' "$method" "$path" "$role" "$code" "$expected"
    cat "$BODY_FILE" >&2 || true
    printf '\n' >&2
    FAILURES=$((FAILURES + 1))
  fi

  if [[ "$capture" == "customer-order" && "$code" == "201" ]]; then
    CUSTOMER_ORDER_ID="$(node -e 'const x=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); process.stdout.write(String(x.id))' "$BODY_FILE")"
  elif [[ "$capture" == "staff-order" && "$code" == "201" ]]; then
    STAFF_ORDER_ID="$(node -e 'const x=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); process.stdout.write(String(x.id))' "$BODY_FILE")"
  fi
}

ORDER_BODY='{"customer":"Day 73 matrix","area":"Bole","restaurantId":1,"paymentMethod":"CASH","lines":[{"dishId":1,"quantity":1}]}'

echo "Day 73 authorization matrix: $BASE_URL"
echo "Seed users: customer=Almaz, courier=Kebede, restaurant=Yod, staff=staff"
echo

# 1. Public restaurant catalogue — 5 cells
for role in customer courier restaurant staff none; do check GET /restaurants "$role" 200; done

# 2. Public restaurant menu — 5 cells
for role in customer courier restaurant staff none; do check GET /restaurants/1/dishes "$role" 200; done

# 3. Upload is role + resource-policy protected. An authorized caller reaches the handler;
#    with no file sent, the handler deliberately answers 400. — 5 cells
check POST /restaurants/1/image customer 403
check POST /restaurants/1/image courier 403
check POST /restaurants/1/image restaurant 400
check POST /restaurants/1/image staff 400
check POST /restaurants/1/image none 401

# 4. Dish update: owner restaurant and staff succeed; other roles are refused. — 5 cells
PATCH_BODY='{"name":"Doro Wat"}'
check PATCH /dishes/1 customer 403 "$PATCH_BODY"
check PATCH /dishes/1 courier 403 "$PATCH_BODY"
check PATCH /dishes/1 restaurant 200 "$PATCH_BODY"
check PATCH /dishes/1 staff 200 "$PATCH_BODY"
check PATCH /dishes/1 none 401 "$PATCH_BODY"

# A second tenant check: Yod (restaurant 1) must not edit Kategna's dish 3 (restaurant 2).
check PATCH /dishes/3 restaurant 403 "$PATCH_BODY"

# 5. Creating orders is customer/staff only. Capture the customer's order for DELETE checks. — 5 cells
check POST /orders customer 201 "$ORDER_BODY" customer-order
check POST /orders courier 403 "$ORDER_BODY"
check POST /orders restaurant 403 "$ORDER_BODY"
check POST /orders staff 201 "$ORDER_BODY" staff-order
check POST /orders none 401 "$ORDER_BODY"

# 6. Read one of Almaz's existing orders. The unassigned courier and restaurant have no visibility. — 5 cells
for role in customer staff; do check GET /orders/8 "$role" 200; done
check GET /orders/8 courier 404
check GET /orders/8 restaurant 404
check GET /orders/8 none 401

# 7. Delete the temporary customer order. DELETE is idempotent for staff; hidden resources stay 404. — 5 cells
if [[ -z "${CUSTOMER_ORDER_ID:-}" ]]; then
  echo "Could not capture the temporary customer order id; cannot complete DELETE row." >&2
  exit 2
fi
check DELETE "/orders/$CUSTOMER_ORDER_ID" customer 204
check DELETE "/orders/$CUSTOMER_ORDER_ID" courier 404
check DELETE "/orders/$CUSTOMER_ORDER_ID" restaurant 404
check DELETE "/orders/$CUSTOMER_ORDER_ID" staff 204
check DELETE "/orders/$CUSTOMER_ORDER_ID" none 401

# 8. Order 3 is assigned to Kebede and is ON_THE_WAY. PREPARING is an illegal backward move:
#    409 proves staff/assigned courier passed authorization and reached the state machine. — 5 cells
STATUS_BODY='{"status":"PREPARING"}'
check PATCH /orders/3/status customer 403 "$STATUS_BODY"
check PATCH /orders/3/status courier 409 "$STATUS_BODY"
check PATCH /orders/3/status restaurant 403 "$STATUS_BODY"
check PATCH /orders/3/status staff 409 "$STATUS_BODY"
check PATCH /orders/3/status none 401 "$STATUS_BODY"

# 9. Logout accepts every authenticated role and refuses anonymous callers. Keep this row last
#    because logout invalidates the user's current refresh hash. — 5 cells
for role in customer courier restaurant staff none; do check POST /auth/logout "$role" 401; done
# The no-token cell above is the one 401. Repeat authenticated calls explicitly:
for role in customer courier restaurant staff; do
  check POST /auth/logout "$role" 204
done
# Remove the staff-created test order (not part of the 45 measured cells).
if [[ -n "${STAFF_ORDER_ID:-}" ]]; then
  code="$(curl -sS -o /dev/null -w "%{http_code}" -X DELETE -H "Authorization: Bearer $STAFF" "$BASE_URL/orders/$STAFF_ORDER_ID")"
  if [[ "$code" != "204" ]]; then
    echo "FAIL cleanup of staff test order $STAFF_ORDER_ID -> $code" >&2
    FAILURES=$((FAILURES + 1))
  fi
fi

echo
echo "$CHECKS authorization cells checked; $FAILURES failed."
if [[ "$FAILURES" -ne 0 ]]; then exit 1; fi
echo "Authorization matrix passed."

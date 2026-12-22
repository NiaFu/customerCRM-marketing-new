#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:8080}"
USER="${CRM_ADMIN_USERNAME:-admin}"
PASSWORD="${CRM_ADMIN_PASSWORD:?Set CRM_ADMIN_PASSWORD}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

call() {
  curl --silent --show-error --fail-with-body --user "$USER:$PASSWORD" \
    -H 'Content-Type: application/json' "$@"
}

echo "Checking authentication..."
call "$BASE_URL/api/me" | jq -e '.username == "admin" and .smsMode == "preview"' >/dev/null
status="$(curl -s -o /dev/null -w '%{http_code}' "$BASE_URL/api/customers")"
test "$status" = "401"

echo "Creating customer..."
customer="$(call -X POST -d '{"name":"Example Customer","phone":"0412345678","source":"CI smoke","marketingConsent":false}' "$BASE_URL/api/customers")"
echo "$customer" | jq -e '.phone == "+61412345678" and .marketingConsent == false' >/dev/null
cid="$(echo "$customer" | jq -r '.id')"

echo "Creating tag and attaching to customer..."
tag="$(call -X POST -d '{"name":"Integration test","color":"#2563eb"}' "$BASE_URL/api/tags")"
tid="$(echo "$tag" | jq -r '.id')"
call -X POST -d '{}' "$BASE_URL/api/customers/$cid/tags/$tid" | jq -e '.tags | length == 1' >/dev/null

echo "Creating a sales opportunity and moving its stage..."
deal="$(call -X POST -d "{\"customerId\":$cid,\"product\":\"Test product\",\"stage\":\"NEW\",\"amount\":1250}" "$BASE_URL/api/deals")"
did="$(echo "$deal" | jq -r '.id')"
call -X PATCH -d '{"stage":"QUOTED"}' "$BASE_URL/api/deals/$did/stage" | jq -e '.stage == "QUOTED"' >/dev/null

echo "Saving activity note..."
call -X POST -d '{"body":"Sent quotation to customer"}' "$BASE_URL/api/customers/$cid/activities" | jq -e '.body == "Sent quotation to customer"' >/dev/null

echo "Verifying marketing SMS is blocked without consent..."
code="$(curl -s -o "$work/block.json" -w '%{http_code}' -u "$USER:$PASSWORD" -H 'Content-Type: application/json' \
    -d "{\"customerId\":$cid,\"purpose\":\"MARKETING\",\"body\":\"Offer\",\"confirmed\":true,\"requestId\":\"56caf145-946a-42a3-933c-cb94d353118a\"}" \
    "$BASE_URL/api/sms/send")"
test "$code" = "400"

echo "Verifying SMS preview and idempotent resubmission..."
payload="{\"customerId\":$cid,\"purpose\":\"SERVICE\",\"body\":\"Your delivery is ready\",\"confirmed\":true,\"requestId\":\"56caf145-946a-42a3-933c-cb94d353118b\"}"
first="$(call -X POST -d "$payload" "$BASE_URL/api/sms/send")"
echo "$first" | jq -e '.status == "PREVIEW" and .providerMessageId == null' >/dev/null
second="$(call -X POST -d "$payload" "$BASE_URL/api/sms/send")"
test "$(echo "$first" | jq -r '.id')" = "$(echo "$second" | jq -r '.id')"
call "$BASE_URL/api/customers/$cid/sms" | jq -e 'length == 1' >/dev/null

echo "Checking safe ClickSend connection diagnostic defaults..."
call "$BASE_URL/api/sms/connection" | jq -e '.provider == "ClickSend" and .configured == false and .mode == "preview" and .testOnly == true' >/dev/null
sms_test_code="$(curl -s -o /dev/null -w '%{http_code}' -u "$USER:$PASSWORD" -X POST "$BASE_URL/api/sms/test-connection")"
test "$sms_test_code" = "409"
sms_unauth="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE_URL/api/sms/test-connection")"
test "$sms_unauth" = "401"

echo "Verifying disabled ERP sync cannot import any data..."
call "$BASE_URL/api/erp/status" | jq -e '.configured == false' >/dev/null
erp_status="$(curl -s -o /dev/null -w '%{http_code}' -u "$USER:$PASSWORD" -X POST "$BASE_URL/api/erp/sync")"
test "$erp_status" = "409"

echo "Verifying order segments start with no orders..."
call "$BASE_URL/api/customers/$cid" | jq -e '.orderCount == 0 and .totalSpendCents == 0' >/dev/null

echo "Verifying bulk SMS requires consent and preserves idempotency..."
second_customer="$(call -X POST -d '{"name":"Fictional Consent Customer","phone":"0412345679","source":"CI smoke","marketingConsent":true,"consentSource":"test-only consent fixture"}' "$BASE_URL/api/customers")"
second_id="$(echo "$second_customer" | jq -r '.id')"
blocked_bulk="{\"customerIds\":[$cid,$second_id],\"body\":\"Preview test\",\"batchId\":\"56caf145-946a-42a3-933c-cb94d353118c\",\"confirmed\":true}"
blocked_code="$(curl -s -o /dev/null -w '%{http_code}' -u "$USER:$PASSWORD" -H 'Content-Type: application/json' -d "$blocked_bulk" "$BASE_URL/api/sms/bulk")"
test "$blocked_code" = "400"
bulk="{\"customerIds\":[$second_id],\"body\":\"Preview only bulk test\",\"batchId\":\"56caf145-946a-42a3-933c-cb94d353118d\",\"confirmed\":true}"
bulk_1="$(call -X POST -d "$bulk" "$BASE_URL/api/sms/bulk")"
bulk_2="$(call -X POST -d "$bulk" "$BASE_URL/api/sms/bulk")"
echo "$bulk_1" | jq -e '.mode == "preview" and .count == 1 and .messages[0].status == "PREVIEW"' >/dev/null
test "$(echo "$bulk_1" | jq -r '.messages[0].smsId')" = "$(echo "$bulk_2" | jq -r '.messages[0].smsId')"

echo "Verifying per-customer email consent controls..."
email_customer="$(call -X POST -d '{"name":"Fictional Email Permission Customer","phone":"0412345680","email":"fictional-consent@example.invalid","source":"CI fixture"}' "$BASE_URL/api/customers")"
email_id="$(echo "$email_customer" | jq -r '.id')"
echo "$email_customer" | jq -e '.emailMarketingConsent == false' >/dev/null

# No customer email address: never grant marketing email permission.
missing_email_code="$(curl -s -o /dev/null -w '%{http_code}' -u "$USER:$PASSWORD" \
  -H 'Content-Type: application/json' -X PATCH \
  -d '{"allowed":true,"consentSource":"fictional test evidence"}' \
  "$BASE_URL/api/customers/$cid/email-permission")"
test "$missing_email_code" = "400"

# Consent-source text is optional, but a positive operator confirmation is mandatory.
missing_confirmation_code="$(curl -s -o /dev/null -w '%{http_code}' -u "$USER:$PASSWORD" \
  -H 'Content-Type: application/json' -X PATCH \
  -d '{"allowed":true}' "$BASE_URL/api/customers/$email_id/email-permission")"
test "$missing_confirmation_code" = "400"

# All consent changes require authentication.
unauth_code="$(curl -s -o /dev/null -w '%{http_code}' \
  -H 'Content-Type: application/json' -X PATCH \
  -d '{"allowed":true,"consentSource":"fictional test evidence"}' \
  "$BASE_URL/api/customers/$email_id/email-permission")"
test "$unauth_code" = "401"

# Grant WITHOUT an optional evidence/source description.
call -X PATCH -d '{"allowed":true,"consentConfirmed":true}' \
  "$BASE_URL/api/customers/$email_id/email-permission" \
  | jq -e '.emailMarketingConsent == true and .emailConsentSource == null and .name == "Fictional Email Permission Customer"' >/dev/null
call "$BASE_URL/api/customers/$email_id/activities" \
  | jq -e 'any(.[]; .body | contains("source not provided"))' >/dev/null

# Supplying an optional source is supported and retained when available.
call -X PATCH -d '{"allowed":true,"consentConfirmed":true,"consentSource":"synthetic showroom opt-in fixture"}' \
  "$BASE_URL/api/customers/$email_id/email-permission" \
  | jq -e '.emailMarketingConsent == true and .emailConsentSource == "synthetic showroom opt-in fixture"' >/dev/null
call "$BASE_URL/api/customers/$email_id/activities" \
  | jq -e 'any(.[]; .body | contains("Email marketing permission enabled"))' >/dev/null

call -X PATCH -d '{"allowed":false}' "$BASE_URL/api/customers/$email_id/email-permission" \
  | jq -e '.emailMarketingConsent == false and .emailConsentSource == null' >/dev/null
call "$BASE_URL/api/customers/$email_id/activities" \
  | jq -e 'any(.[]; .body | contains("Email marketing permission revoked"))' >/dev/null

# The full editor can also save confirmed email permission with an empty source.
call -X PUT -d '{"name":"Fictional Email Permission Customer","phone":"0412345680","email":"fictional-consent@example.invalid","emailMarketingConsent":true,"emailConsentSource":null}' \
  "$BASE_URL/api/customers/$email_id" \
  | jq -e '.emailMarketingConsent == true and .emailConsentSource == null' >/dev/null

# Customer opts out: preserve their preference, suppress email campaigns.
call -X PUT -d '{"name":"Fictional Email Permission Customer","phone":"0412345680","email":"fictional-consent@example.invalid","optedOut":true,"emailMarketingConsent":false}' \
  "$BASE_URL/api/customers/$email_id" \
  | jq -e '.optedOut == true and .emailMarketingConsent == false' >/dev/null
blocked_regrant="$(curl -s -o /dev/null -w '%{http_code}' -u "$USER:$PASSWORD" \
  -H 'Content-Type: application/json' -X PATCH \
  -d '{"allowed":true,"consentConfirmed":true}' \
  "$BASE_URL/api/customers/$email_id/email-permission")"
test "$blocked_regrant" = "400"

# An explicitly opted-out customer cannot be re-enabled through the normal editor.
opted_out_code="$(curl -s -o /dev/null -w '%{http_code}' -u "$USER:$PASSWORD" \
  -H 'Content-Type: application/json' \
  -X PUT -d '{"name":"Fictional Email Permission Customer","phone":"0412345680","email":"fictional-consent@example.invalid","optedOut":true,"emailMarketingConsent":true,"emailConsentSource":"fictional test evidence"}' \
  "$BASE_URL/api/customers/$email_id")"
test "$opted_out_code" = "400"

echo "CRM API smoke test passed."

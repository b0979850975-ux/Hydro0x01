#!/usr/bin/env bash
set -eu

API_URL="${DISEASE_API_URL:-http://127.0.0.1:3000/api/disease-detection/run}"
KEY_FILE="${DISEASE_API_KEY_FILE:-/etc/hydroponic-one/disease-detection-api-key}"

if [ ! -r "$KEY_FILE" ]; then
  echo "Cannot read disease-detection API key: $KEY_FILE" >&2
  exit 1
fi
API_KEY="$(tr -d '\r\n' < "$KEY_FILE")"
if [ -z "$API_KEY" ]; then
  echo "Disease-detection API key file is empty" >&2
  exit 1
fi

exec curl --fail --silent --show-error --max-time 180 \
  -X POST "$API_URL" \
  -H "x-api-key: $API_KEY" \
  -H 'Content-Type: application/json' \
  --data '{}'

#!/usr/bin/env bash
# Asks a running copy the four things the site needs. Usage: bash deploy/gcp/check.sh <base-url>
set -euo pipefail
base="${1%/}"
failed=0
expect() { # name, text that must be in the answer, curl arguments
  local name="$1" want="$2" body status=0
  shift 2
  body="$(curl -sS --fail-with-body --max-time 40 --retry 3 --retry-connrefused "$@")" || status=$?
  if [[ "$status" == 0 && "$body" == *"$want"* ]]; then echo "  ok    $name"; else echo "  FAIL  $name: $(head -c 200 <<<"$body")"; failed=1; fi
}
ask='{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"run_graph","arguments":{"user_message":"How did AWS costs drop?"}}}'
expect "backend is up" '"ok":true' "$base/api/health"
expect "site page" '<div id="root">' "$base/CatPortfolio/"
expect "published layout" '"blocks"' "$base/api/portfolio/public/layout"
expect "chat answers" 'summary' -X POST "$base/mcp" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' -d "$ask"
exit "$failed"

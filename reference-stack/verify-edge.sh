#!/usr/bin/env bash
# Outside-in check of the public webhook hostname.
# Run from a machine that is NOT on the zero-trust network:
#   ./reference-stack/verify-edge.sh hooks.example.com
# Sends read-only GETs plus PUT/DELETE/PATCH/OPTIONS to unregistered webhook paths.
# Exits non-zero if anything other than /webhook/ or /webhook-test/ is reachable,
# or if a method other than GET or POST is not refused with 405.
set -uo pipefail

host="${1:?usage: verify-edge.sh <webhook-host>}"
base="https://${host}"
fail=0

code() { curl -s --path-as-is -o /dev/null -m 15 -X "$1" -w '%{http_code}' "${base}$2"; }

expect() { # method path allowed-codes description
  local got; got="$(code "$1" "$2")"
  if [[ " $3 " == *" ${got} "* ]]; then
    printf 'PASS  %-6s %-40s %s  (%s)\n' "$1" "$2" "$got" "$4"
  else
    printf 'FAIL  %-6s %-40s %s  expected %s (%s)\n' "$1" "$2" "$got" "$3" "$4"
    fail=1
  fi
}

# Admin UI, REST API and anything outside the allowlist: blocked at the edge.
for p in / /signin /rest/login /rest/settings /api/v1/workflows /healthz /metrics \
         /webhook/../rest/settings /webhook/%2e%2e/rest/settings; do
  expect GET "$p" "403" "blocked outside webhook paths"
done

# Webhook paths reach n8n (404 = n8n says the path is not registered).
expect GET /webhook/verify-edge-does-not-exist "404" "webhook path reaches n8n"
expect GET /webhook-test/verify-edge-does-not-exist "404" "test webhook path reaches n8n"

# Only GET and POST may pass the proxy. Everything else must get 405 from nginx.
for p in /webhook/verify-edge-does-not-exist /webhook-test/verify-edge-does-not-exist; do
  for m in PUT DELETE PATCH OPTIONS; do
    expect "$m" "$p" "405" "method refused at proxy"
  done
done

exit "$fail"

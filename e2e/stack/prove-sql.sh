#!/usr/bin/env bash
# Prove SQL delle regole di accesso sullo stack locale. Falliscono se c'è un FAIL o se non arrivano in fondo.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=$(node -p 'JSON.parse(require("fs").readFileSync("e2e/.stack.json","utf8")).db')
case "$db" in *@127.0.0.1:*) ;; *) echo "Non è lo stack locale"; exit 2;; esac
for f in supabase/tests/*_test.sql; do
  out=$(psql "$db" -qAt -v ON_ERROR_STOP=1 -f "$f" 2>&1) || { echo "$out"; echo "✗ $f"; exit 1; }
  if grep -q "|FAIL|\|TEST FALLITI" <<<"$out" || ! grep -q "TUTTI I TEST" <<<"$out"; then grep -v "|OK" <<<"$out"; echo "✗ $f"; exit 1; fi
  echo "✓ $f ($(grep -c '|OK' <<<"$out") prove)"
done

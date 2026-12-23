#!/usr/bin/env bash
# Scarica i programmi dello stack di prova (Linux x86-64), a versione fissa e con l'impronta controllata.
# Uso: e2e/stack/scarica.sh <cartella> [gitleaks]   (con "gitleaks" scarica solo quello)
set -euo pipefail
out=$1; mkdir -p "$out"; tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
prendi() { curl -fsSL --retry 3 -o "$tmp/$1" "$2"; echo "$3  $tmp/$1" | sha256sum -c --quiet; }
if [ "${2:-}" = gitleaks ]; then
  prendi gl.tgz https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz 551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
  tar -xzf "$tmp/gl.tgz" -C "$out" gitleaks; exit 0
fi
prendi auth.tgz https://github.com/supabase/auth/releases/download/v2.200.0/auth-v2.200.0-x86.tar.gz 84447339cac18d6932a2fb849e021056c9e0a8a74a65c433cde9af16851dafe1
prendi pgrst.txz https://github.com/PostgREST/postgrest/releases/download/v16.8/postgrest-v16.8-linux-static-x86-64.tar.xz b71a3d14938c9539d04080d14ecfb21bf2ee010feb8f20261abd38eabcaf2fac
prendi deno.zip https://github.com/denoland/deno/releases/download/v2.9.10/deno-x86_64-unknown-linux-gnu.zip 8ce63c0f2940d01c56d01c24669876398f2308ace98791f0648e882e09cb2b63
tar -xzf "$tmp/auth.tgz" -C "$out" ./auth ./migrations 2>/dev/null || tar -xzf "$tmp/auth.tgz" -C "$out" auth migrations
tar -xJf "$tmp/pgrst.txz" -C "$out" postgrest
python3 -m zipfile -e "$tmp/deno.zip" "$out"; chmod +x "$out/deno"

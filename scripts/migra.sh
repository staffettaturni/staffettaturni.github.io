#!/usr/bin/env bash
# Applica le migrazioni nuove di supabase/migrations al progetto, una volta sola
# ciascuna, registrandole in supabase_migrations.schema_migrations (stesso
# registro della Supabase CLI). Credenziali dall'ambiente:
#   STAFFETTA_DB_HOST, STAFFETTA_DB_USER, STAFFETTA_DB_PASSWORD
set -euo pipefail
cd "$(dirname "$0")/.."
export PGPASSWORD="$STAFFETTA_DB_PASSWORD"
CONN="host=$STAFFETTA_DB_HOST port=5432 dbname=postgres user=$STAFFETTA_DB_USER sslmode=require"
psql "$CONN" -qAt -v ON_ERROR_STOP=1 -c "create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations(version text primary key, statements text[], name text);"
for f in supabase/migrations/*.sql; do
  base=$(basename "$f" .sql); ver=${base%%_*}; name=${base#*_}
  if [ "$(psql "$CONN" -qAt -c "select 1 from supabase_migrations.schema_migrations where version='$ver'")" = "1" ]; then
    echo "già applicata: $base"; continue
  fi
  [ "${1:-}" = "--registra-solo" ] || psql "$CONN" -q -1 -v ON_ERROR_STOP=1 -f "$f"
  psql "$CONN" -qAt -v ON_ERROR_STOP=1 -c "insert into supabase_migrations.schema_migrations(version, name) values ('$ver', '$name')"
  echo "applicata: $base"
done

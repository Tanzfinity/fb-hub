#!/usr/bin/env bash
# Apply supabase/migrations to the local test database, in filename order.
# LOCAL TEST ONLY. Each file runs in its own transaction as role `postgres`; files
# already applied (recorded in supabase_migrations.schema_migrations) are skipped,
# so the script can be re-run after adding a migration. Stops at the first error.
#
#   scripts/db-local/migrate.sh            # apply everything not yet applied
#   scripts/db-local/migrate.sh --dir DIR  # use another migrations folder
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

MIGRATIONS_DIR="$REPO_ROOT/supabase/migrations"
if [[ "${1:-}" == "--dir" ]]; then
  MIGRATIONS_DIR="$(cd "$2" && pwd)"
fi

if ! db_is_running; then
  echo "db-local: the local test database is not running; run scripts/db-local/up.sh first" >&2
  exit 1
fi

mapfile -t applied < <(db_psql -tA -c 'select version from supabase_migrations.schema_migrations')
declare -A done_map=()
for v in "${applied[@]}"; do done_map["$v"]=1; done

count=0
skipped=0
start=$(date +%s)
shopt -s nullglob
for file in "$MIGRATIONS_DIR"/*.sql; do
  name="$(basename "$file" .sql)"
  version="${name%%_*}"
  if [[ -n "${done_map[$version]:-}" ]]; then
    skipped=$((skipped + 1))
    continue
  fi
  out="$(mktemp)"
  if ! db_psql -q -v ON_ERROR_STOP=1 --single-transaction \
    -f "$file" \
    -c "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '${name#*_}')" \
    >"$out" 2>&1; then
    echo "db-local: migration FAILED: $(basename "$file")" >&2
    grep -E 'ERROR|DETAIL|HINT|CONTEXT|LINE|psql:' "$out" | head -20 >&2 || cat "$out" >&2
    rm -f "$out"
    echo "db-local: applied $count migration(s) before the failure" >&2
    exit 1
  fi
  rm -f "$out"
  count=$((count + 1))
done

echo "db-local: applied $count migration(s), $skipped already applied, in $(($(date +%s) - start))s"

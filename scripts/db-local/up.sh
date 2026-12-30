#!/usr/bin/env bash
# Start a fresh, throwaway local PostgreSQL with Supabase stand-ins.
# LOCAL TEST ONLY. Any previous local test database in $TAVENTRA_DB_DIR is wiped.
#
#   scripts/db-local/up.sh            # fresh cluster on port 54329, stand-ins loaded
#   scripts/db-local/up.sh --migrate  # ... then apply every migration
#
# Environment: TAVENTRA_DB_DIR, TAVENTRA_DB_PORT (defaults in lib.sh), PG_MAJOR (e.g. 17)
# or PG_BIN (server binaries), TAVENTRA_DB_OS_USER (OS user that runs the server when
# started as root; default postgres).
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

case "$TAVENTRA_DB_DIR" in
  /tmp/* | /var/tmp/* | "${TMPDIR:-/nonexistent}"/*) ;;
  *)
    if [[ "${TAVENTRA_DB_ALLOW_DIR:-}" != "1" ]]; then
      echo "db-local: refusing to wipe $TAVENTRA_DB_DIR (not under /tmp); set TAVENTRA_DB_ALLOW_DIR=1" >&2
      exit 1
    fi
    ;;
esac

# Stop and remove any earlier local test database.
if db_is_running; then
  as_server_user "$PG_BIN/pg_ctl" -D "$DATA_DIR" -m immediate stop >/dev/null
fi
rm -rf "$TAVENTRA_DB_DIR"
mkdir -p "$DATA_DIR" "$SOCKET_DIR"
if [[ "$(id -u)" == "0" ]]; then
  chown -R "${TAVENTRA_DB_OS_USER:-postgres}" "$TAVENTRA_DB_DIR"
fi
chmod 700 "$DATA_DIR"

# Install the pg_net and pg_cron stand-in extensions (control + script files) into
# the server's extension directory. A real extension of the same name is left alone.
EXT_DIR="$(pg_extension_dir)"
for f in "$DB_LOCAL_DIR"/extensions/*; do
  name="$(basename "$f")"
  base="${name%%.control}"
  base="${base%%--*}"
  existing="$EXT_DIR/$base.control"
  if [[ -f "$existing" ]] && ! grep -q taventra-local-stub "$existing"; then
    echo "db-local: real $base extension found; not installing the stand-in" >&2
    continue
  fi
  if cmp -s "$f" "$EXT_DIR/$name"; then
    continue
  elif [[ -w "$EXT_DIR" ]]; then
    cp "$f" "$EXT_DIR/$name"
  else
    sudo -n cp "$f" "$EXT_DIR/$name"
  fi
done

# Supabase projects use UTF-8, a C.UTF-8-like collation and UTC.
LOCALE_ARGS=(--locale=C.UTF-8)
if ! locale -a 2>/dev/null | grep -qiE '^c\.utf-?8$'; then
  LOCALE_ARGS=(--locale=C)
fi
as_server_user "$PG_BIN/initdb" -D "$DATA_DIR" -U supabase_admin --auth=trust -E UTF8 \
  "${LOCALE_ARGS[@]}" >"$TAVENTRA_DB_DIR/initdb.log"

# max_locks_per_transaction: building the example demo takes about 3,700 locks in one transaction, so suites beside it
# failed with "out of shared memory" at PostgreSQL's own 64.
# jit=off: some builds compile large plans before running them, which made one suite take 88 s in place of 3 s.
as_server_user "$PG_BIN/pg_ctl" -D "$DATA_DIR" -l "$LOG_FILE" -w -t 60 \
  -o "-p $TAVENTRA_DB_PORT -k $SOCKET_DIR -c listen_addresses='' -c timezone=UTC -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c jit=off -c max_connections=50 -c max_locks_per_transaction=256" \
  start >/dev/null

DB_ROLE=supabase_admin db_psql -q -v ON_ERROR_STOP=1 -f "$DB_LOCAL_DIR/supabase-stubs.sql" >/dev/null

cat >"$TAVENTRA_DB_DIR/env" <<EOF
# source this file to point psql at the local test database
export PGHOST=$SOCKET_DIR
export PGPORT=$TAVENTRA_DB_PORT
export PGUSER=postgres
export PGDATABASE=postgres
EOF
chmod 644 "$TAVENTRA_DB_DIR/env"

echo "db-local: PostgreSQL $PG_VERSION ready (socket $SOCKET_DIR, port $TAVENTRA_DB_PORT)"
echo "db-local: connect with: source $TAVENTRA_DB_DIR/env && psql"

if [[ "${1:-}" == "--migrate" ]]; then
  "$DB_LOCAL_DIR/migrate.sh"
fi

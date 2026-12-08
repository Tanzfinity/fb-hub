# Shared settings for the local test database scripts. Sourced, not run.
# LOCAL TEST ONLY: these scripts never connect to a Supabase project.

DB_LOCAL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DB_LOCAL_DIR/../.." && pwd)"

# Each checkout (worktree) gets its own directory and port by default, so parallel
# checkouts never share or wipe each other's database.
_checkout_hash="$(printf '%s' "$REPO_ROOT" | cksum | awk '{print $1}')"
TAVENTRA_DB_DIR="${TAVENTRA_DB_DIR:-/tmp/taventra-db-$((_checkout_hash % 100000))}"
TAVENTRA_DB_PORT="${TAVENTRA_DB_PORT:-$((54329 + _checkout_hash % 600))}"
DATA_DIR="$TAVENTRA_DB_DIR/data"
SOCKET_DIR="$TAVENTRA_DB_DIR/run"
LOG_FILE="$TAVENTRA_DB_DIR/postgres.log"

# Postgres server binaries: PG_BIN, else the newest /usr/lib/postgresql/<n>/bin, else PATH.
if [[ -z "${PG_BIN:-}" ]]; then
  for v in 17 16 15; do
    if [[ -x "/usr/lib/postgresql/$v/bin/pg_ctl" ]]; then
      PG_BIN="/usr/lib/postgresql/$v/bin"
      break
    fi
  done
fi
if [[ -z "${PG_BIN:-}" ]]; then
  PG_BIN="$(dirname "$(command -v pg_ctl 2>/dev/null || echo /nonexistent/pg_ctl)")"
fi
if [[ ! -x "$PG_BIN/pg_ctl" ]]; then
  echo "db-local: cannot find PostgreSQL server binaries; set PG_BIN" >&2
  exit 1
fi
PSQL="$PG_BIN/psql"
[[ -x "$PSQL" ]] || PSQL="$(command -v psql)"

# The server refuses to run as root; run it as an unprivileged OS user instead.
as_server_user() {
  if [[ "$(id -u)" == "0" ]]; then
    local user="${TAVENTRA_DB_OS_USER:-postgres}"
    (cd / && runuser -u "$user" -- "$@")
  else
    "$@"
  fi
}

# psql as a database role (default: postgres, the role migrations run as on Supabase).
db_psql() {
  local role="${DB_ROLE:-postgres}"
  "$PSQL" -X -h "$SOCKET_DIR" -p "$TAVENTRA_DB_PORT" -U "$role" -d postgres "$@"
}

db_is_running() {
  [[ -f "$DATA_DIR/postmaster.pid" ]] && as_server_user "$PG_BIN/pg_ctl" -D "$DATA_DIR" status >/dev/null 2>&1
}

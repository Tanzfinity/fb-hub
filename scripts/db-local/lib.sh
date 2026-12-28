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

# Postgres server binaries, in this order:
#   PG_BIN         an explicit directory (any layout: Debian, PGDG, a tarball build)
#   PG_MAJOR=<n>   /usr/lib/postgresql/<n>/bin, or an error when that major is not installed
#   neither        the newest of /usr/lib/postgresql/{17,16,15}/bin, else PATH
# The live database is Postgres 17; 16 is the fallback where 17 is not installed.
if [[ -z "${PG_BIN:-}" && -n "${PG_MAJOR:-}" ]]; then
  if [[ -x "/usr/lib/postgresql/$PG_MAJOR/bin/pg_ctl" ]]; then
    PG_BIN="/usr/lib/postgresql/$PG_MAJOR/bin"
  else
    echo "db-local: PostgreSQL $PG_MAJOR is not installed in /usr/lib/postgresql/$PG_MAJOR; install it or set PG_BIN" >&2
    exit 1
  fi
fi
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
  echo "db-local: cannot find PostgreSQL server binaries; set PG_BIN or PG_MAJOR" >&2
  exit 1
fi

# Server version (e.g. 17.6) and major (17). With both PG_MAJOR and PG_BIN set, they must agree.
PG_VERSION="$("$PG_BIN/postgres" -V | awk '{print $3}')"
PG_SERVER_MAJOR="${PG_VERSION%%.*}"
if [[ -n "${PG_MAJOR:-}" && "$PG_MAJOR" != "$PG_SERVER_MAJOR" ]]; then
  echo "db-local: PG_MAJOR=$PG_MAJOR but $PG_BIN/postgres is $PG_VERSION" >&2
  exit 1
fi

# psql: the one next to the server, else the same major's Debian one, else PATH (a psql
# of 16 or later talks to a 17 server).
PSQL="$PG_BIN/psql"
[[ -x "$PSQL" ]] || PSQL="/usr/lib/postgresql/$PG_SERVER_MAJOR/bin/psql"
[[ -x "$PSQL" ]] || PSQL="$(command -v psql)"

# The server's extension directory. Ask this server's own pg_config, never one on PATH
# (it may belong to another major). Without one (a tarball build), look next to the binaries.
pg_extension_dir() {
  if [[ -x "$PG_BIN/pg_config" ]]; then
    echo "$("$PG_BIN/pg_config" --sharedir)/extension"
    return
  fi
  local d
  for d in "$PG_BIN/../share/postgresql/extension" "$PG_BIN/../share/extension" \
    "/usr/share/postgresql/$PG_SERVER_MAJOR/extension"; do
    if [[ -f "$d/plpgsql.control" ]]; then
      (cd "$d" && pwd)
      return
    fi
  done
  echo "db-local: cannot find the extension directory for $PG_BIN" >&2
  return 1
}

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
# DB_NAME: another database of the cluster (test.sh makes copies to run suites side by side).
db_psql() {
  local role="${DB_ROLE:-postgres}"
  "$PSQL" -X -h "$SOCKET_DIR" -p "$TAVENTRA_DB_PORT" -U "$role" -d "${DB_NAME:-postgres}" "$@"
}

db_is_running() {
  [[ -f "$DATA_DIR/postmaster.pid" ]] && as_server_user "$PG_BIN/pg_ctl" -D "$DATA_DIR" status >/dev/null 2>&1
}

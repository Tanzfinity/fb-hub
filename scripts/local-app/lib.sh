# Shared settings for the local app scripts. Sourced, not run.
# LOCAL TEST ONLY: nothing here connects to a Supabase project.
#
# Every setting can be overridden, so several copies can run side by side:
#   LOCAL_APP_PORT     the web app (default 3100)
#   LOCAL_API_PORT     the Supabase stand-in (default: app port + 1)
#   TAVENTRA_DB_DIR, TAVENTRA_DB_PORT, PG_BIN, PG_MAJOR   see scripts/db-local/README.md
#   LOCAL_APP_RUN_DIR  logs, passwords, uploads (default: <TAVENTRA_DB_DIR>-app)

LOCAL_APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$LOCAL_APP_DIR/../db-local/lib.sh"

export TAVENTRA_DB_DIR TAVENTRA_DB_PORT PG_BIN
export LOCAL_APP_PORT="${LOCAL_APP_PORT:-3100}"
export LOCAL_API_PORT="${LOCAL_API_PORT:-$((LOCAL_APP_PORT + 1))}"
export LOCAL_APP_RUN_DIR="${LOCAL_APP_RUN_DIR:-$TAVENTRA_DB_DIR-app}"

case "$LOCAL_APP_RUN_DIR/" in
  "$REPO_ROOT"/*)
    echo "local-app: LOCAL_APP_RUN_DIR holds passwords and must be outside the repository" >&2
    exit 1
    ;;
esac

# The app's settings. Every name in .env.example is set here (empty unless listed), because
# Next.js would otherwise fill the gaps from a .env.local that may hold real values.
app_environment() {
  local name
  while read -r name; do
    export "$name="
  done < <(sed -nE 's/^([A-Z][A-Z0-9_]*)=.*/\1/p' "$REPO_ROOT/.env.example")
  export NEXT_PUBLIC_SUPABASE_URL="http://127.0.0.1:$LOCAL_API_PORT"
  export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_local_stand_in_only"
  export NEXT_PUBLIC_SITE_URL="http://localhost:$LOCAL_APP_PORT"
  export NOTIFY_EMAIL_PROVIDER=preview NOTIFY_SMS_PROVIDER=preview
  export NEXT_TELEMETRY_DISABLED=1
}

pid_alive() { [[ -f "$1" ]] && kill -0 "$(cat "$1")" 2>/dev/null; }

port_in_use() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

# wait_for <name> <url> <pid file> <log file>
wait_for() {
  local i
  for i in $(seq 1 120); do
    curl --noproxy '*' -fsS -o /dev/null "$2" 2>/dev/null && return 0
    if ! pid_alive "$3"; then break; fi
    sleep 0.5
  done
  echo "local-app: the $1 did not start; last lines of $4:" >&2
  tail -20 "$4" >&2
  return 1
}

# stop_pid <pid file>: stops only the process this tool started.
stop_pid() {
  if pid_alive "$1"; then
    local pid i
    pid="$(cat "$1")"
    kill "$pid"
    for i in $(seq 1 40); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.1
    done
    if kill -0 "$pid" 2>/dev/null; then kill -9 "$pid"; fi
  fi
  rm -f "$1"
}

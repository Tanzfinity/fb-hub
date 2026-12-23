#!/usr/bin/env bash
# Start the web app on this machine against the local test database. LOCAL TEST ONLY.
#
#   scripts/local-app/start.sh            # database + demo data + API stand-in + production build
#   scripts/local-app/start.sh --dev      # next dev instead of a production build
#   scripts/local-app/start.sh --fresh    # wipe this copy's database first and seed again
#   scripts/local-app/start.sh --no-seed  # leave the data alone (an empty database stays empty)
#
# Settings: lib.sh. LOCAL_APP_FAULT=action_centre:timeout starts with a fault (README.md).
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

MODE=production
FRESH=0
SEED=1
for arg in "$@"; do
  case "$arg" in
    --dev) MODE=dev ;;
    --fresh) FRESH=1 ;;
    --no-seed) SEED=0 ;;
    *)
      echo "local-app: unknown option $arg" >&2
      exit 1
      ;;
  esac
done

API_PID="$LOCAL_APP_RUN_DIR/api.pid"
APP_PID="$LOCAL_APP_RUN_DIR/app.pid"
if pid_alive "$API_PID" || pid_alive "$APP_PID"; then
  echo "local-app: already running from $LOCAL_APP_RUN_DIR; run stop.sh --keep-db first" >&2
  exit 1
fi
for port in "$LOCAL_APP_PORT" "$LOCAL_API_PORT"; do
  if port_in_use "$port"; then
    echo "local-app: port $port is in use; set LOCAL_APP_PORT / LOCAL_API_PORT" >&2
    exit 1
  fi
done
# Two copies cannot share one checkout: a build for one would replace the other's .next.
if pid_alive "$REPO_ROOT/.next/local-app-pid"; then
  echo "local-app: another copy is running from this checkout; use a second git worktree" >&2
  exit 1
fi
mkdir -p "$LOCAL_APP_RUN_DIR"
chmod 700 "$LOCAL_APP_RUN_DIR"

# 1. Database
if [[ "$FRESH" == 1 ]] || [[ ! -d "$DATA_DIR" ]]; then
  "$DB_LOCAL_DIR/up.sh" --migrate
elif db_is_running; then
  "$DB_LOCAL_DIR/migrate.sh"
else
  echo "local-app: $TAVENTRA_DB_DIR holds a stopped database; use --fresh to replace it" >&2
  exit 1
fi
if [[ "$SEED" == 1 ]]; then "$LOCAL_APP_DIR/seed.sh"; fi

app_environment

# 2. The Supabase stand-in
# (it runs the spa-pay function's TypeScript as it is)
node --experimental-transform-types --disable-warning=ExperimentalWarning "$LOCAL_APP_DIR/server.mjs" >"$LOCAL_APP_RUN_DIR/api.log" 2>&1 </dev/null &
echo $! >"$API_PID"
wait_for "API stand-in" "http://127.0.0.1:$LOCAL_API_PORT/__local/health" "$API_PID" \
  "$LOCAL_APP_RUN_DIR/api.log"

# 3. The app. The API address is part of a build, so a build is reused only for the same
#    address and the same source files.
cd "$REPO_ROOT"
NEXT="$REPO_ROOT/node_modules/next/dist/bin/next"
if [[ "$MODE" == production ]]; then
  stamp="$(
    {
      echo "$NEXT_PUBLIC_SUPABASE_URL $NEXT_PUBLIC_SITE_URL"
      git ls-files -co --exclude-standard -z -- src public docs/legal package.json pnpm-lock.yaml \
        next.config.ts tsconfig.json | sort -z | xargs -0 sha1sum 2>/dev/null
    } | sha1sum
  )"
  if [[ "$(cat .next/local-app-stamp 2>/dev/null)" != "$stamp" ]]; then
    echo "local-app: building (log: $LOCAL_APP_RUN_DIR/build.log)"
    rm -rf .next
    if ! node "$NEXT" build >"$LOCAL_APP_RUN_DIR/build.log" 2>&1; then
      tail -30 "$LOCAL_APP_RUN_DIR/build.log" >&2
      stop_pid "$API_PID"
      exit 1
    fi
    echo "$stamp" >.next/local-app-stamp
  fi
  command=start
else
  command=dev
fi
NODE_OPTIONS="--import $LOCAL_APP_DIR/preload.mjs" \
  node "$NEXT" "$command" -H 127.0.0.1 -p "$LOCAL_APP_PORT" \
  >"$LOCAL_APP_RUN_DIR/app.log" 2>&1 </dev/null &
echo $! >"$APP_PID"
mkdir -p .next
cp "$APP_PID" .next/local-app-pid
wait_for "web app" "http://127.0.0.1:$LOCAL_APP_PORT/sign-in" "$APP_PID" "$LOCAL_APP_RUN_DIR/app.log"

echo "local-app: http://localhost:$LOCAL_APP_PORT ($MODE)"
echo "local-app: users and passwords: $LOCAL_APP_RUN_DIR/users.json"
echo "local-app: calls per page: node scripts/local-app/calls.mjs"

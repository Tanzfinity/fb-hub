#!/usr/bin/env bash
# Stop what start.sh started: the app, the API stand-in and this copy's database.
#   scripts/local-app/stop.sh            # stop everything; delete the database and passwords
#   scripts/local-app/stop.sh --keep-db  # stop the two servers; leave the database running
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

stop_pid "$LOCAL_APP_RUN_DIR/app.pid"
stop_pid "$LOCAL_APP_RUN_DIR/api.pid"
if [[ "${1:-}" == "--keep-db" ]]; then
  echo "local-app: servers stopped; database still running in $TAVENTRA_DB_DIR"
  exit 0
fi
"$DB_LOCAL_DIR/down.sh"
# Only files this tool wrote.
rm -rf "$LOCAL_APP_RUN_DIR/storage"
rm -f "$LOCAL_APP_RUN_DIR"/{users.json,requests.jsonl,api.log,app.log,build.log}
rmdir "$LOCAL_APP_RUN_DIR" 2>/dev/null || true

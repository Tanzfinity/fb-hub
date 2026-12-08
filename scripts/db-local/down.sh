#!/usr/bin/env bash
# Stop the local test database and delete its files. LOCAL TEST ONLY.
#   scripts/db-local/down.sh          # stop and delete
#   scripts/db-local/down.sh --keep   # stop only (data stays in $TAVENTRA_DB_DIR)
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

if db_is_running; then
  as_server_user "$PG_BIN/pg_ctl" -D "$DATA_DIR" -m fast stop >/dev/null
  echo "db-local: stopped"
else
  echo "db-local: not running"
fi

if [[ "${1:-}" != "--keep" ]]; then
  case "$TAVENTRA_DB_DIR" in
    /tmp/* | /var/tmp/* | "${TMPDIR:-/nonexistent}"/*) rm -rf "$TAVENTRA_DB_DIR" ;;
    *) [[ "${TAVENTRA_DB_ALLOW_DIR:-}" == "1" ]] && rm -rf "$TAVENTRA_DB_DIR" ;;
  esac
fi

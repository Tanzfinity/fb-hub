#!/usr/bin/env bash
# Fill the local test database with the showcase demo business and one sign-in for each kind
# of person. LOCAL TEST ONLY. Does nothing when the users are already there.
# New random passwords are written to <run dir>/users.json (mode 600) and never printed.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

if [[ "$(db_psql -Atc "select count(*) from auth.users where email = 'owner@oakmere-demo.test'")" != 0 ]]; then
  echo "local-app: already seeded"
  exit 0
fi
mkdir -p "$LOCAL_APP_RUN_DIR"
chmod 700 "$LOCAL_APP_RUN_DIR"
policy_version="$(sed -nE 's/^export const LEGAL_VERSION = "([0-9.]+)".*/\1/p' "$REPO_ROOT/src/legal/version.ts")"
if [[ -z "$policy_version" ]]; then
  echo "local-app: LEGAL_VERSION not found in src/legal/version.ts" >&2
  exit 1
fi

users="$LOCAL_APP_RUN_DIR/users.json"
rm -f "$users"
(
  umask 077
  db_psql -q -At -v ON_ERROR_STOP=1 -v policy_version="$policy_version" \
    -f "$LOCAL_APP_DIR/seed.sql" >"$users.new"
)
mv "$users.new" "$users"
db_psql -q -c "vacuum analyze" 2>/dev/null
echo "local-app: seeded $(node -p "require('$users').length") sign-ins; passwords in $users"

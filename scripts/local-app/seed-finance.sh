#!/usr/bin/env bash
# Add a complete example business for Finance (Fernhill Hotels) to the local test database, and check its month against the
# hand-worked sheet in docs/FINANCE_EXAMPLE_MONTH.md. LOCAL TEST ONLY.
# The sign-ins owner@fernhill.test and manager@fernhill.test get a random password in <run dir>/finance-users.json (mode 600);
# it is never printed. Does nothing when the business is already there.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

if [[ "$(db_psql -Atc "select count(*) from public.organisations where slug = 'fernhill'")" != 0 ]]; then
  echo "local-app: the finance example is already there"
  exit 0
fi
mkdir -p "$LOCAL_APP_RUN_DIR"
chmod 700 "$LOCAL_APP_RUN_DIR"
policy_version="$(sed -nE 's/^export const LEGAL_VERSION = "([0-9.]+)".*/\1/p' "$REPO_ROOT/src/legal/version.ts")"
password="$(head -c 18 /dev/urandom | base64 | tr '+/' 'Az')-7q"
{
  # psql reads the values from its input, so no other program on this machine sees the password
  printf "\\set pw '%s'\n\\set policy_version '%s'\n" "$password" "$policy_version"
  printf '\\set sheet `cat %q`\n' "$LOCAL_APP_DIR/finance-example.json"
  cat "$LOCAL_APP_DIR/seed-finance.sql" "$LOCAL_APP_DIR/seed-finance-2.sql"
} | db_psql -q -At -v ON_ERROR_STOP=1
users="$LOCAL_APP_RUN_DIR/finance-users.json"
(
  umask 077
  printf '[{"key":"owner","email":"owner@fernhill.test","password":"%s"},{"key":"manager","email":"manager@fernhill.test","password":"%s"}]\n' "$password" "$password" >"$users"
)
echo "local-app: finance example ready; passwords in $users"

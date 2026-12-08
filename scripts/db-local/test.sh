#!/usr/bin/env bash
# Run the SQL suites in supabase/tests against the local test database.
# LOCAL TEST ONLY. Each suite is a self-rolling-back DO block whose last statement
# raises "... TESTS PASSED ..." on success; anything else is a failure.
#
#   scripts/db-local/test.sh                      # every suite
#   scripts/db-local/test.sh rls_core hr_pay      # chosen suites (name or path)
#
# Exit status is non-zero when any suite fails.
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

TESTS_DIR="$REPO_ROOT/supabase/tests"
run_t0=$(date +%s%N)

if ! db_is_running; then
  echo "db-local: the local test database is not running; run scripts/db-local/up.sh --migrate first" >&2
  exit 1
fi

suites=()
if [[ $# -eq 0 ]]; then
  for f in "$TESTS_DIR"/*.sql; do suites+=("$f"); done
else
  for arg in "$@"; do
    if [[ -f "$arg" ]]; then
      suites+=("$(cd "$(dirname "$arg")" && pwd)/$(basename "$arg")")
    elif [[ -f "$TESTS_DIR/$arg" ]]; then
      suites+=("$TESTS_DIR/$arg")
    elif [[ -f "$TESTS_DIR/$arg.sql" ]]; then
      suites+=("$TESTS_DIR/$arg.sql")
    elif [[ -f "$TESTS_DIR/${arg}_test.sql" ]]; then
      suites+=("$TESTS_DIR/${arg}_test.sql")
    else
      echo "db-local: no suite called $arg" >&2
      exit 2
    fi
  done
fi

# One seed business, as any real database has (see seed.sql). Skip with NO_SEED=1.
if [[ -z "${NO_SEED:-}" ]]; then
  if ! seed_out="$(db_psql -q -v ON_ERROR_STOP=1 -f "$DB_LOCAL_DIR/seed.sql" 2>&1)"; then
    printf 'db-local: seed.sql failed:\n%s\n' "$seed_out" >&2
    exit 1
  fi
fi

pass=0
fail=0
failed=()
results=()
for suite in "${suites[@]}"; do
  name="$(basename "$suite" .sql)"
  t0=$(date +%s%N)
  out="$(db_psql -q -v ON_ERROR_STOP=1 --single-transaction -f "$suite" 2>&1)"
  ms=$((($(date +%s%N) - t0) / 1000000))
  # The raised message: "psql:<file>:<line>: ERROR:  <message>"
  msg="$(printf '%s\n' "$out" | grep -m1 -oE 'ERROR: +.*' | sed -E 's/^ERROR: +//')"
  [[ -z "$msg" ]] && msg="(no message raised) $(printf '%s' "$out" | tail -1)"
  status=FAIL
  if [[ "$msg" == *"TESTS PASSED"* && "$msg" != *"FAILED"* ]]; then
    status=PASS
    # "n/m" or "n of m checks": every check must have run.
    if [[ "$msg" =~ \(([0-9]+)/([0-9]+)\) ]] || [[ "$msg" =~ ([0-9]+)\ of\ ([0-9]+)\ checks ]]; then
      if [[ "${BASH_REMATCH[1]}" != "${BASH_REMATCH[2]}" ]]; then status=FAIL; fi
    fi
  fi
  if [[ "$status" == PASS ]]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    failed+=("$name")
    if [[ -n "${VERBOSE:-}" ]]; then printf '%s\n' "$out" >&2; fi
  fi
  results+=("$(printf '%-28s %-4s %6sms  %s' "$name" "$status" "$ms" "$msg")")
  printf '%s\n' "${results[-1]}"
done

run_ms=$((($(date +%s%N) - run_t0) / 1000000))
echo
echo "db-local: $pass passed, $fail failed, $((pass + fail)) suites"
printf 'db-local: PostgreSQL %s, total %d.%03ds (seed + suites)\n' "$PG_VERSION" $((run_ms / 1000)) $((run_ms % 1000))
if [[ $fail -gt 0 ]]; then
  echo "db-local: failed: ${failed[*]}"
  exit 1
fi

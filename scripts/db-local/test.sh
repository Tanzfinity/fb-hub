#!/usr/bin/env bash
# Run the SQL suites in supabase/tests against the local test database.
# LOCAL TEST ONLY. Each suite is a self-rolling-back DO block whose last statement
# raises "... TESTS PASSED ..." on success; anything else is a failure.
#
#   scripts/db-local/test.sh                      # every suite
#   scripts/db-local/test.sh rls_core hr_pay      # chosen suites (name or path)
#   TEST_JOBS=4 scripts/db-local/test.sh          # four at once, each in its own copy of the database
#
# With TEST_JOBS above 1 a suite with a line "-- Parts: <n>" runs as <n> parts (test.part = 1 to <n>), which
# together check everything that it checks as a whole.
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

# A task is a suite, or "suite|part|parts".
jobs="${TEST_JOBS:-1}"
[[ "$jobs" =~ ^[1-9][0-9]*$ ]] || { echo "db-local: TEST_JOBS must be a number from 1" >&2; exit 2; }
tasks=()
if [[ "$jobs" -gt 1 ]]; then
  # The long ones first, so that none of them is left to run alone at the end. A demo is also built before other suites leave
  # emptied tables behind: their statistics once made its build take ten minutes instead of one.
  first=() last=()
  for suite in "${suites[@]}"; do
    parts="$(sed -n '1,30s/^-- Parts: \([0-9][0-9]*\)$/\1/p' "$suite" | head -1)"
    if [[ -n "$parts" ]]; then
      for ((p = 1; p <= parts; p++)); do tasks+=("$suite|$p|$parts"); done
    elif [[ "$(basename "$suite")" =~ ^(demo_|fin_|showcase|spa_) ]]; then
      first+=("$suite")
    else
      last+=("$suite")
    fi
  done
  tasks+=(${first[@]+"${first[@]}"} ${last[@]+"${last[@]}"})
else
  tasks=("${suites[@]}")
fi

work="$(mktemp -d)"
copies=()
clean_up() {
  local c
  for c in ${copies[@]+"${copies[@]}"}; do
    DB_ROLE=supabase_admin DB_NAME=template1 db_psql -q -c "drop database if exists $c with (force)" >/dev/null 2>&1
  done
  rm -rf "$work"
}
trap clean_up EXIT

run_task() {
  local n="$1" suite part parts name t0 ms out msg status opts
  IFS='|' read -r suite part parts <<<"${tasks[$n]}"
  name="$(basename "$suite" .sql)"
  opts="${PGOPTIONS:-}"
  if [[ -n "$part" ]]; then
    name="$name ($part of $parts)"
    opts="$opts -c test.part=$part"
  fi
  t0=$(date +%s%N)
  out="$(PGOPTIONS="$opts" db_psql -q -v ON_ERROR_STOP=1 --single-transaction -f "$suite" 2>&1)"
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
  if [[ "$status" == FAIL && -n "${VERBOSE:-}" ]]; then printf '%s\n' "$out" >&2; fi
  printf '%-28s %-4s %6sms  %s\n' "$name" "$status" "$ms" "$msg"
  printf '%s %s\n' "$status" "$name" >"$work/result.$n"
}

# Takes the next task that nobody has taken, until none is left.
worker() {
  local n
  for ((n = 0; n < ${#tasks[@]}; n++)); do
    if mkdir "$work/taken.$n" 2>/dev/null; then run_task "$n"; fi
  done
}

if [[ "$jobs" -gt 1 ]]; then
  # A copy needs a moment in which nobody is connected to the database.
  for ((w = 2; w <= jobs; w++)); do
    copy="taventra_copy_$w"
    copies+=("$copy")
    if ! copy_out="$(DB_ROLE=supabase_admin DB_NAME=template1 db_psql -q -v ON_ERROR_STOP=1 \
      -c "drop database if exists $copy with (force)" -c "create database $copy template postgres" 2>&1)"; then
      printf 'db-local: could not copy the database (is somebody connected to it?):\n%s\n' "$copy_out" >&2
      exit 1
    fi
  done
  for copy in "${copies[@]}"; do DB_NAME="$copy" worker & done
  worker
  wait
else
  worker
fi

pass=0
fail=0
failed=()
for ((n = 0; n < ${#tasks[@]}; n++)); do
  # A task without a result is a failure: it never ended.
  result="$(cat "$work/result.$n" 2>/dev/null || echo "FAIL $(basename "${tasks[$n]%%|*}" .sql)")"
  if [[ "$result" == PASS* ]]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    failed+=("${result#* }")
  fi
done

run_ms=$((($(date +%s%N) - run_t0) / 1000000))
echo
echo "db-local: $pass passed, $fail failed, ${#suites[@]} suites$([[ ${#tasks[@]} -ne ${#suites[@]} ]] && echo " in ${#tasks[@]} parts")"
printf 'db-local: PostgreSQL %s, total %d.%03ds (seed + suites)\n' "$PG_VERSION" $((run_ms / 1000)) $((run_ms % 1000))
if [[ $fail -gt 0 ]]; then
  echo "db-local: failed: ${failed[*]}"
  exit 1
fi

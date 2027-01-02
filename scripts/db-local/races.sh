#!/usr/bin/env bash
# Two people pressing at the same moment: checks that need two database sessions, so a SQL suite
# cannot hold them. LOCAL TEST ONLY; run after up.sh --migrate:
#
#   scripts/db-local/races.sh
#
# Each check opens session 1, makes its change and holds it uncommitted; session 2 makes the
# clashing change; then session 1 commits. Exactly one of the two may win.
#   R1 two bookings confirmed in one room          R2 a booking moved into a room as another takes it
#   R3 two owners suspend each other               R4 two owners set each other's last day
#   R5 one owner is deleted while the other is suspended
#   R6 the form that gives a demo is sent twice: one demo      R7 the person with its link sets the workspace up twice: one
#   R8 the last own workplace ends while another property adds the person   R9 the other way round
#      (nobody is left with only places added from elsewhere)
#   R10 two people change one monthly cost          R11 two people save one bill
#   R12 one person changes a monthly cost as another ends it
#   R13 two people upload the same accounts        R14 two people upload different accounts
#   R15 a pay rise, and R16 a move to another property, saved while the month is being closed: the closed
#       month and its wage totals hold one moment. Session 1 also holds a table that is read after the wages.
#   R17 the price of a voucher is recorded while it is used, and R18 used while its price is recorded: both hold
#   R19 two people record different prices         R20 a deposit is given back as another says it is kept
#   R21 a credit note is issued as another says the deposit is kept, and R22 the other way round: never both
#   R23 two people type the tips of a company for two days: both stay; R24 for the same day: one amount, the last
#   R25 two people make one payroll file: one file, with the bonus once        R26 two make files of different periods: the bonus is in one
#   R27 a bonus is changed while a file with it is made: the file has the amount it had, and the change is refused
#   R28 two people agree to one pay change: one rate       R29 two people confirm the tips of a month: once
#   R30 two people make the timesheets of one week from the rota: each shift once
#   R31 the same, while another presses "They worked it"
#   R32 one administrator says that a demo is bought while another ends it
#   R33 the page of a demo that is just over answers while a job is busy with it
#   R34 two people type the same new bill, each in their own way: one bill      R35 two bills are joined to one delivery: it is on one
#   R36 a bill is paid twice at once: one payment  R37 a bill that a till paid is approved twice at once: one payment, on the day of the till
#   R38 a demo that ran out is bought, and R39 kept, just before the job deletes it: it stays; R40 bought just after: it is gone, and the Console says so
#   R41 one delivery is sent twice at the same moment: booked once      R42 two managers give one open shift to two people: one of them has it
#   R43 two managers publish a week at once: one publication      R44 a leaver's shift is given to a colleague while the week is published: the colleague keeps it
#   R45 erasing one person hits the time limit of the job: it is written down, and the next run takes the next person
#   R46 the night's function is called twice with one job: one reading        R47 a person presses Read now as the night begins: one reading
#   R48 one person divides the accounts anew as another uses what was read: no deadlock, and nothing of the old division is used
#   R49 two workers begin to send for one connection: one of them does        R50 two people press "Send to Xero" for one bill: it waits once
#   R51 a bill is voided, R52 its approval is taken back, R53 sending is switched off, as the bill is about to go: it doesn't
#   R54 a bill is voided just after it set off: it is remembered as one that may be there       R55 two workers take the next bill: one takes it
#   R56 a payment made in Xero is read as a person records the same one here: it counts once, and R57 the other way round
# Everything is made in a throwaway business that is deleted at the end.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
db_is_running || { echo "db-local: run scripts/db-local/up.sh --migrate first" >&2; exit 1; }

q() { db_psql -qAt -v ON_ERROR_STOP=1 -c "$1"; }
sfx="$(q "select substr(md5(random()::text), 1, 8)")"
o1="$(q 'select gen_random_uuid()')"
o2="$(q 'select gen_random_uuid()')"
v="$(q 'select gen_random_uuid()')"
g1="$(q 'select gen_random_uuid()')"
g2="$(q 'select gen_random_uuid()')"
p="$(q 'select gen_random_uuid()')"
org=""
cleanup() {
  q "delete from private.platform_admins where user_id in ('$o1', '$o2'); alter table public.organisations disable trigger a_business_stays; delete from public.organisations where slug like 'race-demo-%-$sfx'; alter table public.organisations enable trigger a_business_stays; delete from private.demos where business_name = 'Race demo'; delete from auth.users where id = '$v'" >/dev/null || true
  [[ -n "$org" ]] && q "alter table public.organisations disable trigger a_business_stays; delete from public.organisations where id = '$org'; alter table public.organisations enable trigger a_business_stays" >/dev/null || true
  q "delete from public.access_grants where email like 'race-%-$sfx@example.test';
     delete from auth.users where id in ('$o1', '$o2', '$g1', '$g2', '$p') or email like 'race-%-$sfx@example.test'" >/dev/null || true
}
trap cleanup EXIT

as() { echo "select set_config('request.jwt.claims', '{\"sub\":\"$1\",\"role\":\"authenticated\",\"aal\":\"aal2\"}', false); set role authenticated;"; }
q "insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
   select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'race-' || substr(x::text, 1, 8) || '-$sfx@example.test', now(), now(), now()
   from unnest(array['$o1', '$o2']::uuid[]) x;
   insert into public.access_grants (email) select email from auth.users where id in ('$o1', '$o2')" >/dev/null
org="$(q "$(as "$o1") select id from public.create_organisation('Race test', 'race-$sfx', '{restaurant}', 'Site')" | tail -1)"
loc="$(q "select id from public.locations where organisation_id = '$org'")"
q "insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
     select '$org', 'module', key, 'manual' from public.modules where status = 'available';
   insert into public.organisation_modules (organisation_id, module_key) values ('$org', 'staff'), ('$org', 'events') on conflict do nothing;
   insert into public.memberships (organisation_id, user_id, role_id)
     select '$org', '$o2', id from public.roles where organisation_id = '$org' and key = 'owner'" >/dev/null
m1="$(q "select id from public.memberships where organisation_id = '$org' and user_id = '$o1'")"
m2="$(q "select id from public.memberships where organisation_id = '$org' and user_id = '$o2'")"

fails=0
# race <label> <user 1> <sql 1> <user 2> <sql 2> <query that must give the expected value> <expected>
race() {
  local label="$1" got log
  log="$(mktemp -d)"
  db_psql -qAt -v ON_ERROR_STOP=1 -c "$(as "$2")" -c "begin" -c "$3" -c "select pg_sleep(1.5)" -c "commit" >"$log/1" 2>&1 &
  local p1=$!
  sleep 0.6
  db_psql -qAt -v ON_ERROR_STOP=1 -c "$(as "$4")" -c "$5" >"$log/2" 2>&1 || true
  wait "$p1" || true
  got="$(q "$6")"
  if [[ "$got" == "$7" ]] && ! grep -qi 'deadlock' "$log/1" "$log/2"; then
    echo "PASS $label"
  else
    echo "FAIL $label (got $got, expected $7)"
    grep -h ERROR "$log/1" "$log/2" || true
    fails=$((fails + 1))
  fi
  rm -rf "$log"
}

room="$(q "$(as "$o1") select public.ev_save_space('$org', null, '$loc', 'Hall', 100, 100, null)" | tail -1)"
room2="$(q "$(as "$o1") select public.ev_save_space('$org', null, '$loc', 'Annexe', 100, 100, null)" | tail -1)"
event() { q "$(as "$o1") select public.ev_save_event('$org', null, '$loc', '$1', '$2', 'party', $3, $3 + interval '5 hours', 40, null, null, null, null, '{}')" | tail -1; }
day="date_trunc('day', now()) + interval '40 days'"
a="$(event "$room" 'Party A' "$day")"
b="$(event "$room" 'Party B' "$day")"
held="select count(*) from public.ev_events where space_id = '$room' and status in ('provisional', 'confirmed')"
race "R1 two bookings confirmed in one room" \
  "$o1" "select public.ev_set_status('$org', '$a', 'confirmed', null)" \
  "$o2" "select public.ev_set_status('$org', '$b', 'provisional', null)" "$held" 1

q "update public.ev_events set status = 'enquiry', confirmed_at = null where organisation_id = '$org'" >/dev/null
c="$(event "$room2" 'Party C' "$day")"
q "$(as "$o1") select public.ev_set_status('$org', '$c', 'confirmed', null)" >/dev/null
race "R2 a booking moved into a room as another takes it" \
  "$o1" "select public.ev_set_status('$org', '$a', 'confirmed', null)" \
  "$o2" "select public.ev_save_event('$org', '$c', '$loc', '$room', 'Party C', 'party', $day, $day + interval '5 hours', 40, null, null, null, null, '{}')" "$held" 1

owners="select count(*) from public.memberships m join public.roles r on r.id = m.role_id
        where m.organisation_id = '$org' and r.key = 'owner' and m.status = 'active' and m.ends_on is null and m.deleted_at is null"
both="alter table public.memberships disable trigger user;
      update public.memberships set status = 'active', ends_on = null, deleted_at = null where organisation_id = '$org';
      alter table public.memberships enable trigger user"
race "R3 two owners suspend each other" \
  "$o1" "update public.memberships set status = 'suspended' where id = '$m2'" \
  "$o2" "update public.memberships set status = 'suspended' where id = '$m1'" "$owners" 1
q "$both" >/dev/null
race "R4 two owners set each other's last day" \
  "$o1" "select public.set_member_dates('$m2', null, current_date + 30)" \
  "$o2" "select public.set_member_dates('$m1', null, current_date + 30)" "$owners" 1
q "$both" >/dev/null
race "R5 one owner is deleted while the other is suspended" \
  "$o1" "select public.delete_member('$m2')" \
  "$o2" "update public.memberships set status = 'suspended' where id = '$m1'" "$owners" 1

q "$both; insert into public.organisation_modules (organisation_id, module_key) values ('$org', 'finance') on conflict do nothing" >/dev/null
rent() { echo "select public.fin_save_regular_cost('$org', '{\"location_id\": \"$loc\", \"name\": \"Rent\", \"line\": \"rent\", $1}')"; }
r1="$(q "$(as "$o1") $(rent '"net_pence": 100, "from_month": "2026-01-01"')" | tail -1)"
race "R10 two people change one monthly cost" \
  "$o1" "$(rent "\"id\": \"$r1\", \"net_pence\": 200, \"from_month\": \"2026-03-01\"")" \
  "$o2" "$(rent "\"id\": \"$r1\", \"net_pence\": 300, \"from_month\": \"2026-03-01\"")" \
  "select string_agg(net_pence::text, ',') from private.fin_regular_costs where organisation_id = '$org' and to_month is null" 200
r2="$(q "$(as "$o1") $(rent '"net_pence": 100, "from_month": "2026-01-01"')" | tail -1)"
race "R12 one person changes a monthly cost as another ends it" \
  "$o1" "$(rent "\"id\": \"$r2\", \"net_pence\": 200, \"from_month\": \"2026-06-01\"")" \
  "$o2" "select public.fin_end_regular_cost('$org', '$r2', '2026-03-01')" \
  "select to_month from private.fin_regular_costs where id = '$r2'" 2026-05-01
bill() { echo "select public.fin_save_bill('$org', '{\"location_id\": \"$loc\", \"supplier_name\": \"Printer\", \"bill_date\": \"2026-01-05\", \"line\": \"marketing\", $1}')"; }
b1="$(q "$(as "$o1") $(bill '"net_pence": 100')" | tail -1)"
seen="$(q "select updated_at from private.fin_bills where id = '$b1'")"
race "R11 two people save one bill" \
  "$o1" "$(bill "\"id\": \"$b1\", \"seen\": \"$seen\", \"net_pence\": 200")" \
  "$o2" "$(bill "\"id\": \"$b1\", \"seen\": \"$seen\", \"net_pence\": 300")" \
  "select net_pence from private.fin_bills where id = '$b1'" 200

acc="$(q "select date_trunc('month', now() - interval '2 months')::date")"
acc2="$(q "select date_trunc('month', now() - interval '3 months')::date")"
seen="$(q "$(as "$o1") select public.fin_import('$org', '$loc', 'a.csv', '[]', '[]', null, true) ->> 'seen'" | tail -1)"
accounts() { echo "select public.fin_import('$org', '$loc', '$1.csv', '[{\"key\": \"sales\", \"name\": \"Sales\", \"amounts\": {\"$2\": $3}}]', '[]', '$seen')"; }
race "R13 two people upload the same accounts" \
  "$o1" "$(accounts first "$acc" 500)" "$o2" "$(accounts second "$acc" 500)" \
  "select string_agg(file_name, ',') from private.fin_imports where organisation_id = '$org'" first.csv
seen="$(q "$(as "$o1") select public.fin_import('$org', '$loc', 'a.csv', '[]', '[]', null, true) ->> 'seen'" | tail -1)"
race "R14 two people upload different accounts for one month" \
  "$o1" "$(accounts first "$acc2" 500)" "$o2" "$(accounts second "$acc2" 600)" \
  "select string_agg(r.amount_pence::text, ',') from private.fin_imports i join private.fin_import_rows r on r.import_id = i.id where i.organisation_id = '$org' and i.month = '$acc2'" 500

# Two properties where nothing but wages is missing, with six people each at one: £10 an hour for 100 hours.
q "insert into public.organisation_modules (organisation_id, module_key) select '$org', x from unnest(array['staff', 'rota', 'time_attendance', 'hr_pay', 'finance']) x on conflict do nothing;
   insert into public.locations (organisation_id, name) values ('$org', 'Pay one'), ('$org', 'Pay two');
   insert into private.fin_not_used (organisation_id, location_id, line) select '$org', l.id, x from public.locations l cross join unnest(array['energy', 'rent', 'business_rates', 'insurance']) x where l.organisation_id = '$org' and l.name like 'Pay %';
   insert into private.fin_sources (organisation_id, location_id, figure, owner) select '$org', l.id, x, 'none' from public.locations l
     cross join unnest(array['sales_rooms', 'sales_food_drink', 'sales_events', 'sales_spa', 'sales_other', 'stock', 'repairs']) x where l.organisation_id = '$org' and l.name like 'Pay %';
   do \$\$ declare l record; u uuid; m uuid; begin
     for l in select id, n from public.locations, generate_series(1, 6) n where organisation_id = '$org' and name like 'Pay %' loop
       u := gen_random_uuid();
       insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
       values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'race-' || substr(u::text, 1, 8) || '-$sfx@example.test', now(), now(), now());
       insert into public.memberships (organisation_id, user_id, role_id) select '$org', u, id from public.roles where organisation_id = '$org' and key = 'team_member' returning id into m;
       insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary) values ('$org', m, l.id, true);
       insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values ('$org', m, 'hourly', 1000, '2024-01-01');
       insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, status, method)
       select '$org', l.id, m, d, d + interval '10 hours', 'completed', 'manager' from generate_series(timestamptz '2026-06-01 08:00+00', '2026-06-10 08:00+00', interval '1 day') d;
     end loop;
   end \$\$" >/dev/null
pay1="$(q "select id from public.locations where organisation_id = '$org' and name = 'Pay one'")"
pay2="$(q "select id from public.locations where organisation_id = '$org' and name = 'Pay two'")"
hold="reset role; lock table private.fin_closed_days in access exclusive mode"
close() { echo "select public.fin_set_month_status('$org', '$1', '2026-06-01', 'locked', null, true, ${2:-null})"; }
one="(select t.membership_id from public.time_entries t where t.location_id = '$pay1' order by t.membership_id limit 1)"
# as the records say, given out, the wages that are kept and the wages that are told
kept() { echo "select concat_ws(' ', private.fin_clock_same('$org', m.location_id, m.month, m.rows, m.pension_bp), (select count(*) from private.fin_releases r where r.month_id = m.id),
  (select sum((x ->> 'amount_pence')::bigint) from jsonb_array_elements(m.rows) x where x ->> 'line' = 'wages')) from private.fin_months m where m.location_id = '$1' and m.status = 'locked'"; }
race "R15 a pay rise while the month is being closed" \
  "$o1" "$hold; update private.pay_rates set amount_pence = 2000 where membership_id = $one" "$o2" "$(close "$pay1")" "$(kept "$pay1")" "t 1 700000"
# the person's hours were in the first property's release, so the second one is hidden, which is confirmed
race "R16 somebody moves to a property while it is being closed" \
  "$o1" "$hold; update public.time_entries set location_id = '$pay2' where membership_id = $one" "$o2" "$(close "$pay2" "'hidden pay_changed'")" "$(kept "$pay2")" "t 1 800000"

# Demos that the owner gives: an administrator of the Console ($o1, for these two checks only) and the person with the link ($v).
q "insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
   values ('$v', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'race-demo-$sfx@example.test', now(), now(), now());
   insert into private.platform_admins (user_id) values ('$o1'), ('$o2')" >/dev/null
demo="$(q 'select gen_random_uuid()')"
day="((now() at time zone 'Europe/London')::date + 3)"
make="select public.admin_create_demo('$demo', 'own', 'Race demo', 'Cleo Contact', 'race-demo-$sfx@example.test', '{tasks}', $day)"
db_psql -qAt -v ON_ERROR_STOP=1 -c "$(as "$o1") begin; $make; select pg_sleep(1.5); commit" >/dev/null 2>&1 &
first=$!
sleep 0.6
q "$(as "$o1") $make" >/dev/null || true
wait "$first" || true
made="$(q "select count(*) from private.demos where business_name = 'Race demo'")"
if [[ "$made" == 1 ]]; then
  echo "PASS R6 one demo is made with two clicks"
else
  echo "FAIL R6 one demo is made with two clicks ($made demos)"
  fails=$((fails + 1))
fi
token="$(q "$(as "$o1") select public.admin_demo_new_link('$demo')" | tail -1)"
q "$(as "$v") select public.demo_claim('$token')" >/dev/null
setup() { echo "select id from public.create_organisation('Race demo', 'race-demo-$1-$sfx', '{hotel}', 'Site')"; }
db_psql -qAt -v ON_ERROR_STOP=1 -c "$(as "$v") begin; $(setup a); select pg_sleep(1.5); commit" >/dev/null 2>&1 &
first=$!
sleep 0.6
q "$(as "$v") $(setup b)" >/dev/null 2>&1 || true
wait "$first" || true
made="$(q "select count(*) || ' ' || bool_and(is_demo) from public.organisations where slug like 'race-demo-%-$sfx'")"
if [[ "$made" == "1 true" ]]; then
  echo "PASS R7 one demo makes one workspace"
else
  echo "FAIL R7 one demo makes one workspace ($made)"
  fails=$((fails + 1))
fi
over="now() - interval '1 minute'"
q "update private.demos set ends_at = $over where id = '$demo'; update public.organisations set demo_expires_at = $over where slug like 'race-demo-%-$sfx'" >/dev/null
db_psql -qAt -c "begin; select 1 from private.demos d join public.organisations o on o.id = d.organisation_id where d.id = '$demo' for update; select pg_sleep(1.5); commit" >/dev/null 2>&1 &
first=$!
sleep 0.4
made="$(q "$(as "$v") set statement_timeout = '700ms'; select public.my_ended_demo() ->> 'kind'" 2>&1 | tail -1 || true)"
wait "$first" || true
if [[ "$made" == "own" ]]; then
  echo "PASS R33 the page of an ended demo waits for nobody"
else
  echo "FAIL R33 the page of an ended demo waits for nobody ($made)"
  fails=$((fails + 1))
fi
q "$(as "$o1") select public.admin_demo_set_end('$demo', $day)" >/dev/null
# One says that they bought it while the other ends it: whoever is first, the business is either real and open, or a demo that is over.
db_psql -qAt -v ON_ERROR_STOP=1 -c "$(as "$o1") begin; select public.admin_demo_bought('$demo'); select pg_sleep(1.5); commit" >/dev/null 2>&1 &
first=$!
sleep 0.6
q "$(as "$o2") select public.admin_demo_end('$demo')" >/dev/null 2>&1 || true
wait "$first" || true
made="$(q "select concat_ws(' ', o.is_demo, o.suspended_at is null, d.bought_at is not null) from private.demos d join public.organisations o on o.id = d.organisation_id where d.id = '$demo'")"
if [[ "$made" == "f t t" ]]; then
  echo "PASS R32 a demo is bought while another administrator ends it"
else
  echo "FAIL R32 a demo is bought while another administrator ends it ($made)"
  fails=$((fails + 1))
fi
# An own workspace that ran out is deleted while the owner says that they bought it, or keeps it: one of the two wins, and what was bought stays.
run_out="update private.demos set bought_at = null, created_at = now() - interval '300 days', ends_at = private.uk_day_start(current_date - 120, true) where id = '$demo';
  alter table public.organisations disable trigger real_stays_real; alter table public.organisations disable trigger a_same_business;
  update public.organisations o set is_demo = true, created_at = now() - interval '299 days', demo_expires_at = d.ends_at from private.demos d where d.id = '$demo' and o.id = d.organisation_id;
  alter table public.organisations enable trigger real_stays_real; alter table public.organisations enable trigger a_same_business;
  delete from private.platform_audit_log where action = 'demo.bought' and organisation_id = (select organisation_id from private.demos where id = '$demo');
  update private.demos set delete_warned_at = now() - interval '20 days', keep_until = null where id = '$demo'"
state="select (select count(*) from public.organisations where slug like 'race-demo-%-$sfx') || ' ' || (select count(*) from private.demos where id = '$demo')"
# Only for this test a bought business is turned back into a demo.
q "alter table public.organisations disable trigger bought_is_for_good; $run_out; alter table public.organisations enable trigger bought_is_for_good" >/dev/null
demo_race() { # name, what comes first, what comes second, how it must end
  db_psql -qAt -v ON_ERROR_STOP=1 -c "begin; $2; select pg_sleep(1.5); commit" >/dev/null 2>&1 &
  first=$!
  sleep 0.6
  second="$(q "$3" 2>&1 | grep -v "^CONTEXT\|^PL/" || true)"
  wait "$first" || true
  made="$(q "$state") $second"
  if [[ "$made" == $4 ]]; then echo "PASS $1"; else
    echo "FAIL $1 ($made)"
    fails=$((fails + 1))
  fi
}
delete="reset role; select private.demo_run_out()"
demo_race "R38 a demo that ran out is bought just before the job deletes it" "$(as "$o1") select public.admin_demo_bought('$demo')" "$delete" "1 1 "
q "alter table public.organisations disable trigger bought_is_for_good; $run_out; alter table public.organisations enable trigger bought_is_for_good" >/dev/null
demo_race "R39 a demo that ran out is kept just before the job deletes it" "$(as "$o1") select public.admin_demo_keep('$demo')" "$delete" "1 1 "
q "$run_out" >/dev/null
demo_race "R40 a demo is bought just after the job began to delete it" "$delete" "$(as "$o1") select public.admin_demo_bought('$demo')" "0 0 *not there any more*"
q "delete from private.platform_admins where user_id in ('$o1', '$o2');
   alter table public.organisations disable trigger a_business_stays; delete from public.organisations where slug like 'race-demo-%-$sfx'; alter table public.organisations enable trigger a_business_stays; delete from private.demos where id = '$demo'" >/dev/null

site2="$(q "insert into public.locations (organisation_id, name) values ('$org', 'Site two') returning id")"
q "insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
   select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'race-' || substr(x::text, 1, 8) || '-$sfx@example.test', now(), now(), now()
   from unnest(array['$g1', '$g2', '$p']::uuid[]) x;
   insert into public.memberships (organisation_id, user_id, role_id)
   select '$org', y.u, r.id from (values ('$g1'::uuid, 'general_manager'), ('$g2', 'general_manager'), ('$p', 'team_member')) y(u, k)
   join public.roles r on r.organisation_id = '$org' and r.key = y.k;
   insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary)
   select '$org', m.id, y.l, true from (values ('$g1'::uuid, '$loc'::uuid), ('$g2', '$site2'), ('$p', '$loc')) y(u, l)
   join public.memberships m on m.organisation_id = '$org' and m.user_id = y.u" >/dev/null
mp="$(q "select id from public.memberships where organisation_id = '$org' and user_id = '$p'")"
state="select count(*) filter (where added_from_elsewhere) || '/' || count(*) from public.employee_assignments where membership_id = '$mp'"
ends="select public.set_member_departments('$mp', '$loc', null, null)"
adds="select public.set_member_departments('$mp', '$site2', '{}', null)"
race "R8 the last own workplace ends while another property adds the person" "$g1" "$ends" "$g2" "$adds" "$state" 0/0
q "insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary) values ('$org', '$mp', '$loc', true)" >/dev/null
race "R9 another property adds the person while the last own workplace ends" "$g2" "$adds" "$g1" "$ends" "$state" 0/1

q "insert into public.organisation_modules (organisation_id, module_key) values ('$org', 'spa') on conflict do nothing" >/dev/null
# as the app before the price was asked did it: no price
voucher() { q "$(as "$o1") select public.spa_issue_voucher('$org', '{\"kind\":\"value\",\"value_pence\":10000,\"expires_on\":\"2099-12-31\",\"location_id\":\"$loc\"}') ->> 'code'" | tail -1; }
booking() { q "insert into public.spa_bookings (organisation_id, location_id, ref, guest_name, payment, total_pence) values ('$org', '$loc', 'SPA-' || upper(translate(substr(md5(random()::text), 1, 5), '01', 'xy')), 'Race', 'desk', 4000) returning id"; }
use() { echo "reset role; select private.spa_redeem_voucher('$org', '$loc', '$(booking)', '$1', false)"; }
price() { echo "select public.spa_set_voucher_price('$org', (select id from public.spa_vouchers where organisation_id = '$org' and code = '$1'), jsonb_build_object('paid_pence', $2, 'paid_on', current_date, 'paid_by', 'card'))"; }
said() { echo "select balance_pence || ' ' || paid_pence from public.spa_vouchers where organisation_id = '$org' and code = '$1'"; }
v1="$(voucher)" v2="$(voucher)" v3="$(voucher)"
race "R17 the price of a voucher is recorded while it is used" "$o1" "$(use "$v1")" "$o2" "$(price "$v1" 8000)" "$(said "$v1")" "6000 8000"
race "R18 a voucher is used while its price is recorded" "$o1" "$(price "$v2" 8000)" "$o2" "$(use "$v2")" "$(said "$v2")" "6000 8000"
race "R19 two people record different prices" "$o1" "$(price "$v3" 8000)" "$o2" "$(price "$v3" 7000)" "$(said "$v3")" "10000 8000"
off="$(event "$room" 'Party off' "$day + interval '9 days'")"
inv="$(q "update public.ev_events set status = 'cancelled', cancelled_at = now() where id = '$off';
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on)
  values ('$org', '$loc', '$off', 'deposit', 1, 'R-1', '{}', 50000, current_date - 9, current_date) returning id")"
q "insert into public.ev_invoice_payments (organisation_id, invoice_id, amount_pence, paid_on, method) values ('$org', '$inv', 50000, current_date - 8, 'card')" >/dev/null
race "R20 a deposit is given back as another says it is kept" \
  "$o1" "select public.ev_keep_deposit('$org', '$inv', 50000, current_date, 50000)" \
  "$o2" "select public.ev_record_payment('$org', '$inv', 50000, current_date, 'bank', null, true, false, 50000)" \
  "select (select coalesce(sum(amount_pence), 0) from private.ev_kept where invoice_id = '$inv') || ' ' || (select count(*) from public.ev_invoice_payments where invoice_id = '$inv' and refund)" "50000 0"

q "insert into public.ev_invoice_settings (location_id, organisation_id, legal_name, address, phone, email, prefix, first_number) values ('$loc', '$org', 'Race Limited', '1 High Street', '020 7946 0100', 'race@example.test', 'RC', 100) on conflict do nothing" >/dev/null
credited() { # event invoice : a draft credit note of £400 is ready; prints the press
  q "$(as "$o1") select public.ev_save_invoice_draft('$org', '$1', 'credit', jsonb_build_object('client_name', 'Race', 'client_company', '', 'client_address', '1 Low Road', 'reference', '', 'supply_on', null, 'due_on', null, 'notes', 'Agreed', 'credits', '$2'::uuid,
    'lines', jsonb_build_array(jsonb_build_object('name', 'Deposit', 'note', '', 'quantity', 1, 'price_pence', 40000, 'vat_bp', null))), null)" >/dev/null
  echo "select public.ev_issue_invoice('$org', '$1', 'credit', '$(q "$(as "$o1") select public.ev_preview_invoice('$org', '$1', 'credit') ->> 'check'" | tail -1)')"
}
n=1
for order in keep credit; do
  n=$((n + 1))
  off="$(event "$room" "Party $order" "$day + interval '$((n + 9)) days'")"
  inv="$(q "update public.ev_events set status = 'cancelled', cancelled_at = now() where id = '$off';
    insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on)
    values ('$org', '$loc', '$off', 'deposit', $n, 'R-$n', '{\"vat\": {\"net_pence\": 50000}, \"rates\": [{\"vat_bp\": null, \"net_pence\": 50000, \"vat_pence\": 0, \"gross_pence\": 50000}]}', 50000, current_date - 9, current_date) returning id")"
  q "insert into public.ev_invoice_payments (organisation_id, invoice_id, amount_pence, paid_on, method) values ('$org', '$inv', 50000, current_date - 8, 'card')" >/dev/null
  keep="select public.ev_keep_deposit('$org', '$inv', 50000, current_date, 50000)"
  note="$(credited "$off" "$inv")"
  got="select (select coalesce(sum(amount_pence), 0) from private.ev_kept where invoice_id = '$inv') || ' ' || (select coalesce(sum(total_pence), 0) from public.ev_invoices where credits_id = '$inv')"
  if [[ $order == keep ]]; then race "R21 a credit note is issued as another says the deposit is kept" "$o1" "$keep" "$o2" "$note" "$got" "50000 0"
  else race "R22 a deposit is kept as another issues a credit note" "$o1" "$note" "$o2" "$keep" "$got" "0 40000"; fi
done

q "insert into public.organisation_modules (organisation_id, module_key) values ('$org', 'finance') on conflict do nothing; select private.fin_ensure_company('$org')" >/dev/null
co="$(q "select id from private.fin_companies where organisation_id = '$org' limit 1")"
tips() { echo "select public.fin_save_cash_settings('$org', '$co', jsonb_build_object('tips_owed_pence', $1, 'tips_on', (now() at time zone 'Europe/London')::date - $2))"; }
got="select string_agg(pence::text, ' ' order by on_day) from private.fin_company_tips where company_id = '$co'"
race "R23 two people type the tips of a company for two days" "$o1" "$(tips 100 9)" "$o2" "$(tips 200 5)" "$got" "100 200"
race "R24 two people type them for the same day" "$o1" "$(tips 300 5)" "$o2" "$(tips 400 5)" "$got" "100 400"

q "insert into public.organisation_modules (organisation_id, module_key) values ('$org', 'rota'), ('$org', 'time_attendance'), ('$org', 'hr_pay') on conflict do nothing;
   insert into public.memberships (organisation_id, user_id, role_id) select '$org', '$p', id from public.roles where organisation_id = '$org' and key = 'team_member' on conflict do nothing" >/dev/null
mp="$(q "select id from public.memberships where organisation_id = '$org' and user_id = '$p'")"
q "insert into public.employee_assignments (organisation_id, membership_id, location_id) values ('$org', '$mp', '$loc') on conflict do nothing;
   insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values ('$org', '$mp', 'hourly', 1500, '2025-01-01');
   insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
     values ('$org', '$loc', '$mp', '2026-03-02 09:00Z', '2026-03-02 14:00Z', 'manager', 'approved', 0)" >/dev/null
bonus() { q "insert into private.pay_requests (organisation_id, membership_id, kind, pay_type, pence, from_on, reason, state) values ('$org', '$mp', '$1', $2, 5000, '2026-03-05', 'Race test', '$3') returning id"; }
make() { echo "select public.pay_make_run('$org', '2026-03-01', '$1', null, null, true)"; }
got="select (select count(*) from private.pay_runs where organisation_id = '$org' and state = 'made') || ' ' || (select coalesce(sum(pence), 0) from private.pay_run_items where organisation_id = '$org' and live)"
b1="$(bonus bonus null approved)"
race "R25 two people make one payroll file" "$o1" "$(make 2026-03-31)" "$o2" "$(make 2026-03-31)" "$got" "1 5000"
q "$(as "$o1") select public.pay_take_back_run((select (x ->> 'id')::uuid from jsonb_array_elements(public.pay_runs('$org')) x where x ->> 'state' = 'made'), true)" >/dev/null
race "R26 two people make files of different periods" "$o1" "$(make 2026-03-30)" "$o2" "$(make 2026-03-29)" "$got" "2 5000"
for i in 1 2; do q "$(as "$o1") select public.pay_take_back_run((select (x ->> 'id')::uuid from jsonb_array_elements(public.pay_runs('$org')) x where x ->> 'state' = 'made' limit 1), true)" >/dev/null; done
race "R27 a bonus is changed while a file with it is made" "$o1" "$(make 2026-03-28)" "$o2" "select public.pay_change_request('$b1', 1, 9000, current_date, 'Race test')" "$got || ' ' || (select pence || state from private.pay_requests where id = '$b1')" "1 5000 5000approved"
r1="$(bonus rate "'hourly'" waiting)"
race "R28 two people agree to one pay change" "$o1" "select public.pay_decide('$r1', 1, 'approve')" "$o2" "select public.pay_decide('$r1', 1, 'approve')" "select count(*) from private.pay_rates where membership_id = '$mp' and amount_pence = 5000" 1
q "insert into private.hr_settings (organisation_id, tips_by, tips_way) values ('$org', 'we', 'equal') on conflict (organisation_id) do update set tips_by = 'we', tips_way = 'equal'" >/dev/null
t1="$(q "$(as "$o1") select public.pay_tips_start('$org', '$loc', '2026-03-01', 777)" | tail -1)"
basis="$(q "$(as "$o1") select public.pay_tips_period('$t1') ->> 'basis'" | tail -1)"
confirm="select public.pay_tips_save('$t1', 1, '{\"pence\": 777, \"basis\": \"$basis\", \"shares\": [{\"membership_id\": \"$mp\", \"pence\": 777}]}', true)"
race "R29 two people confirm the tips of a month" "$o1" "$confirm" "$o2" "$confirm" "select (select state || version from private.tip_periods where id = '$t1') || ' ' || (select sum(pence) from private.tip_shares where period_id = '$t1')" "confirmed2 777"

# A finished week with one published shift of one person.
q "insert into public.organisation_modules (organisation_id, module_key) values ('$org', 'rota'), ('$org', 'time_attendance') on conflict do nothing" >/dev/null
for r in R30 R31; do
  monday="$([[ $r == R30 ]] && echo 2026-04-06 || echo 2026-04-13)"
  s1="$(q "insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at) values ('$org', '$loc', '$mp', '$monday 09:00Z', '$monday 15:00Z') returning id")"
  q "update public.shifts set status = 'published' where id = '$s1'" >/dev/null
  made="select public.create_timesheets_from_shifts('$loc', '$monday', array['$s1']::uuid[])"
  if [[ $r == R30 ]]; then
    race "R30 two people make the timesheets of one week" "$o1" "$made" "$o2" "$made" "select count(*) from public.time_entries where shift_id = '$s1'" 1
  else
    race "R31 timesheets from the rota as another says they worked it" "$o1" "select public.add_time_for_shift('$s1')" "$o2" "$made" "select count(*) from public.time_entries where shift_id = '$s1'" 1
  fi
done

race "R34 two people type the same bill" \
  "$o1" "$(bill '"reference": "INV 77", "net_pence": 100')" "$o2" "$(bill '"reference": "inv77", "net_pence": 100')" \
  "select count(*) from private.fin_bills where organisation_id = '$org' and reference is not null" 1
q "insert into public.organisation_modules (organisation_id, module_key) values ('$org', 'stock') on conflict do nothing" >/dev/null
item="$(q "insert into public.st_items (organisation_id, location_id, name, category, unit, unit_cost_exact) values ('$org', '$loc', 'Flour', 'food', 'kg', 100) returning id")"
batch="$(q 'select gen_random_uuid()')"
q "insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_pence, unit_cost_exact, batch_id, occurred_at)
   values ('$org', '$loc', '$item', 'delivery', 5, 5, 100, 100, '$batch', '2026-01-04 08:00Z')" >/dev/null
food() { echo "select public.fin_save_bill('$org', '{\"location_id\": \"$loc\", \"supplier_name\": \"Mill\", \"reference\": \"$1\", \"bill_date\": \"2026-01-05\", \"line\": \"stock_food\", \"area\": \"food_drink\", \"net_pence\": 500, \"deliveries\": [\"$batch\"]}')"; }
race "R35 two bills are joined to one delivery" "$o1" "$(food M1)" "$o2" "$(food M2)" \
  "select count(*) || ' ' || count(distinct bill_id) from private.fin_bill_lines where organisation_id = '$org' and live" "1 1"
q "insert into private.fin_settings (organisation_id, payments_from) values ('$org', '2026-01-01') on conflict (organisation_id) do update set payments_from = excluded.payments_from" >/dev/null
b1="$(q "select id from private.fin_bills where organisation_id = '$org' and reference = 'M1'")"
seen="$(q "select updated_at from private.fin_bills where id = '$b1'")"
pay="select public.fin_pay_bills('$org', '2026-01-06', 'bank', null, '[{\"bill_id\": \"$b1\", \"amount_pence\": 500, \"seen\": \"$seen\"}]')"
race "R36 a bill is paid twice at once" "$o1" "$pay" "$o2" "$pay" "select count(*) || ' ' || sum(amount_pence) from private.fin_bill_payments where bill_id = '$b1'" "1 500"
q "$(as "$o1") select public.fin_save_bill_setup('$org', jsonb_build_object('approve_from', current_date, 'needs_photo', false))" >/dev/null
out="$(q "with t as (insert into private.fin_tills (organisation_id, location_id, name) values ('$org', '$loc', 'Bar') returning id),
  c as (insert into private.fin_till_counts (organisation_id, location_id, till_id, day, version, notes, coins_pence, counted_pence, float_pence, client_id, counted_at)
        select '$org', '$loc', t.id, current_date - 1, 1, '{}', 0, 0, 0, gen_random_uuid(), now() from t returning id)
  insert into private.fin_paid_out (organisation_id, location_id, count_id, what, pence) select '$org', '$loc', c.id, 'Ice', 2500 from c returning id")"
b1="$(q "$(as "$o1") select public.fin_bill_paid_out('$org', '$out', '{\"supplier_name\": \"Ice Co\", \"line\": \"laundry\", \"area\": \"shared\", \"net_pence\": 2500, \"vat_pence\": 0}')" | tail -1)"
seen="$(q "select updated_at from private.fin_bills where id = '$b1'")"
yes="select public.fin_decide_bill('$org', '$b1', '$seen', 'approve')"
race "R37 a bill that a till paid is approved twice at once" "$o2" "$yes" "$o2" "$yes" \
  "select (select approval from private.fin_bills where id = '$b1') || ' ' || count(*) || ' ' || sum(amount_pence) || ' ' || bool_and(paid_on = current_date - 1) from private.fin_bill_payments where bill_id = '$b1'" "approved 1 2500 true"

twice="$(q 'select gen_random_uuid()')"
book="select public.st_book_delivery('$org', '$loc', null, 'DN 1', '[{\"item_id\": \"$item\", \"quantity\": 5}]', '$twice')"
race "R41 one delivery is sent twice at the same moment" "$o1" "$book" "$o1" "$book" \
  "select count(*) || ' ' || sum(quantity_change)::int from public.st_movements where batch_id = '$twice'" "1 5"
open="$(q "insert into public.shifts (organisation_id, location_id, starts_at, ends_at) values ('$org', '$loc', now() + interval '20 days', now() + interval '20 days 6 hours') returning id")"
race "R42 two managers give one open shift to two people" \
  "$o1" "select public.assign_open_shift('$org', '$open', '$m1')" "$o2" "select public.assign_open_shift('$org', '$open', '$m2')" \
  "select (membership_id = '$m1')::text from public.shifts where id = '$open'" true
# Publishing opens the shifts of somebody who left. Two managers publish at once: one publication. And a shift that another manager gives to a colleague at that moment stays with the colleague.
lv="$(q 'select gen_random_uuid()')"
q "insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
   values ('$lv', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'race-l-$sfx@example.test', now(), now(), now())" >/dev/null
m3="$(q "insert into public.memberships (organisation_id, user_id, role_id) select '$org', '$lv', id from public.roles where organisation_id = '$org' and key = 'owner' returning id")"
gone="$(q "insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at) values ('$org', '$loc', '$m3', now() + interval '30 days', now() + interval '30 days 6 hours') returning id")"
week="$(q "select date_trunc('week', (now() + interval '30 days') at time zone 'Europe/London')::date")"
publish="select public.publish_rota_week('$org', '$loc', '$week')"
publications="(select count(*) from public.rota_publications where location_id = '$loc' and week_start = '$week')"
leaves="update public.memberships set status = 'suspended' where id = '$m3'"
q "$(as "$o1") $publish" >/dev/null
q "$leaves" >/dev/null
race "R43 two managers publish a week at once" "$o1" "$publish" "$o2" "$publish" \
  "select $publications || ' ' || (membership_id is null)::text from public.shifts where id = '$gone'" "2 true"
q "update public.memberships set status = 'active' where id = '$m3'; update public.shifts set membership_id = '$m3' where id = '$gone'" >/dev/null
q "$(as "$o1") $publish" >/dev/null
q "$leaves" >/dev/null
race "R44 a leaver's shift is given to a colleague while the week is published" "$o1" "update public.shifts set membership_id = '$m2' where id = '$gone'" "$o2" "$publish" \
  "select (membership_id = '$m2')::text || ' ' || changed_since_publish::text from public.shifts where id = '$gone'" "true false"

# The job that erases people hits its time limit: here a lock holds the first person, and the limit is one second. It is written down, and the next run takes the next person.
for i in 1 2; do
  q "insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
     values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'race-e$i-$sfx@example.test', now(), now(), now());
     insert into public.memberships (organisation_id, user_id, role_id, status, deleted_at) select '$org', u.id, r.id, 'suspended', now() from auth.users u, public.roles r where u.email = 'race-e$i-$sfx@example.test' and r.organisation_id = '$org' and r.key = 'team_member';
     insert into public.deleted_members (organisation_id, membership_id, user_id, full_name, retain_until) select '$org', m.id, m.user_id, 'Race erased $i', '2001-01-0$i' from public.memberships m join auth.users u on u.id = m.user_id where u.email = 'race-e$i-$sfx@example.test'" >/dev/null
done
db_psql -qAt -c "begin" -c "select 1 from public.memberships m join public.deleted_members d on d.membership_id = m.id where d.full_name = 'Race erased 1' and d.organisation_id = '$org' for update of m" -c "select pg_sleep(4)" -c "commit" >/dev/null 2>&1 &
held=$!
sleep 0.6
first="$(db_psql -qAt -c "set statement_timeout = '1s'" -c "select private.purge_deleted_members(1)" 2>/dev/null || true)"
second="$(db_psql -qAt -c "set statement_timeout = '30s'" -c "select private.purge_deleted_members(1)" 2>/dev/null || true)"
wait "$held" || true
made="$first $second $(q "select string_agg(full_name || ' ' || (erase_tried_on is not null)::text, ',') from public.deleted_members where organisation_id = '$org' and full_name like 'Race erased %'") $(q "select count(*) from private.app_faults where route = 'Erasing deleted people' and digest = '57014' and last_at > now() - interval '1 minute'")"
if [[ "$made" == "0 1 Race erased 1 true 1" ]]; then
  echo "PASS R45 erasing one person hits the time limit: written down, and the next run takes the next person"
else
  echo "FAIL R45 erasing one person hits the time limit ($made)"
  fails=$((fails + 1))
fi

# The accounting software of one company: switched on for a moment, and back as it was.
was="$(q "select coalesce((select value from private.app_settings where key = 'integrations_enabled'), 'none') || ' ' || (select enabled from private.integration_providers where key = 'xero')")"
q "insert into private.app_settings (key, value) values ('integrations_enabled', 'on') on conflict (key) do update set value = 'on'; update private.integration_providers set enabled = true where key = 'xero'" >/dev/null
switches_back() {
  if [[ "${was% *}" == none ]]; then q "delete from private.app_settings where key = 'integrations_enabled'"; else q "update private.app_settings set value = '${was% *}' where key = 'integrations_enabled'"; fi
  q "update private.integration_providers set enabled = ${was#* } where key = 'xero'"
}
trap 'switches_back >/dev/null || true; cleanup' EXIT
link="$(q "with c as (insert into private.fin_companies (organisation_id, name) values ('$org', 'Race Ltd') returning id),
  k as (insert into public.integration_connections (organisation_id, provider, kind, status, created_by) values ('$org', 'xero', 'accounting', 'active', '$o1') returning id)
  insert into private.fin_links (organisation_id, company_id, connection_id, provider, external_id, external_name, connected_by) select '$org', c.id, k.id, 'xero', 'race-$sfx', 'Race Ltd', '$o1' from c, k returning id")"
server="reset role; set role service_role;"
job="$(q "update private.fin_links set job_id = gen_random_uuid(), job_at = now() where id = '$link' returning job_id")"
race "R46 the night's function is called twice with one job" "$o1" "$server select public.fin_link_claim('first', null, '$job')" "$o2" "$server select public.fin_link_claim('second', null, '$job')" \
  "select read_worker || ' ' || tries || ' ' || (job_id is null) from private.fin_links where id = '$link'" "first 1 true"
job="$(q "update private.fin_links set job_id = gen_random_uuid(), job_at = now(), read_worker = null, reading_until = null, tries = 0 where id = '$link' returning job_id")"
race "R47 a person presses Read now as the night begins" "$o1" "$server select public.fin_link_claim('person', '$link')" "$o2" "$server select public.fin_link_claim('night', null, '$job')" \
  "select read_worker || ' ' || tries from private.fin_links where id = '$link'" "person 1"

# session 1 has the company and deletes what was read a moment later, as fin_link_split() and the end of a link do; session 2 uses what was read
month="$(q "select date_trunc('month', now() - interval '2 months')::date")"
q "update private.fin_links set read_worker = 'w', reading_until = now() + interval '5 minutes' where id = '$link'; select public.fin_link_save_read('$link', 'w', '$month', '[{\"id\": \"a\", \"name\": \"A\", \"section\": \"income\", \"pence\": \"100\"}]', 100)" >/dev/null
IFS='|' read -r read seen stamp <<<"$(q "$(as "$o1") select m ->> 'read', m ->> 'seen' from jsonb_array_elements(public.fin_link_waiting('$org') -> 'links' -> 0 -> 'months') m" | tail -1)|$(q "select updated_at from private.fin_links where id = '$link'")"
race "R48 the accounts are divided anew as somebody uses what was read" "$o1" "reset role; select 1 from private.fin_links where id = '$link' for update; select pg_sleep(1.2); $(as "$o1") select public.fin_link_split('$org', '$link', '$stamp', '{}')" \
  "$o2" "select public.fin_use_read('$org', '$read', '$seen')" \
  "select (select count(*) from private.fin_link_reads where link_id = '$link') || ' ' || (select count(*) from private.fin_imports where organisation_id = '$org' and source = 'link')" "0 0"

# bills that are sent as drafts
company="$(q "select company_id from private.fin_links where id = '$link'")"
q "update private.fin_links set read_worker = null, reading_until = null, scopes = '{accounting.invoices,accounting.contacts,accounting.attachments}' where id = '$link';
   update private.fin_links set can_send = true, send_from = current_date - 30 where id = '$link'" >/dev/null
race "R49 two workers begin to send for one connection" "$o1" "$server select public.fin_send_open('first', '$link')" "$o2" "$server select public.fin_send_open('second', '$link')" \
  "select send_worker from private.fin_links where id = '$link'" first
q "update private.fin_links set send_worker = 'w', send_until = now() + interval '10 minutes' where id = '$link'" >/dev/null
made="select count(*) || ' ' || count(*) filter (where state = 'waiting') || ' ' || count(started_at) from private.fin_link_sends where bill_id ="
# a bill, approved unless said otherwise
sendable() {
  local id
  id="$(q "$(as "$o1") select public.fin_save_bill('$org', jsonb_build_object('company_id', '$company', 'location_id', '$loc', 'supplier_name', '$1', 'reference', '$1', 'bill_date', current_date - 2, 'line', 'laundry', 'area', 'shared', 'net_pence', 700))" | tail -1)"
  q "update private.fin_bills set approval = '${2:-approved}' where id = '$id'" >/dev/null
  echo "$id"
}
# the same, and a worker has it in its hands: $sending
taken() {
  b1="$(sendable "$1")"
  sending="$(q "insert into private.fin_link_sends (link_id, organisation_id, bill_id) values ('$link', '$org', '$b1') returning id")"
  q "update private.fin_links set can_send = true, send_from = current_date - 30, send_worker = 'w', send_until = now() + interval '10 minutes' where id = '$link'; select public.fin_send_next('$link', 'w', array['$b1']::uuid[])" >/dev/null
}
b1="$(sendable S1 not_needed)"
press="select public.fin_send_bills('$org', array['$b1']::uuid[])"
race "R50 two people press Send to Xero for one bill" "$o1" "$press" "$o2" "$press" "$made '$b1'" "1 1 0"
go() { echo "$server select public.fin_send_start('$sending', 'w')"; }
taken S2
race "R51 a bill is voided as it is about to go" "$o1" "select public.fin_void_bill('$org', '$b1', 'Typed twice')" "$o2" "$(go)" "$made '$b1'" "1 1 0"
taken S3
race "R52 its approval is taken back as it is about to go" "$o1" "reset role; update private.fin_bills set approval = 'sent_back' where id = '$b1'" "$o2" "$(go)" "$made '$b1'" "1 1 0"
taken S4
seen="$(q "select updated_at from private.fin_links where id = '$link'")"
race "R53 sending is switched off as a bill is about to go" "$o1" "select public.fin_link_options('$org', '$link', '$seen', '{\"can_send\": false}')" "$o2" "$(go)" \
  "select (select count(started_at) from private.fin_link_sends where bill_id = '$b1') || ' ' || can_send::text from private.fin_links where id = '$link'" "0 false"
taken S5
race "R54 a bill is voided just after it set off" "$o1" "$(go)" "$o2" "select public.fin_void_bill('$org', '$b1', 'Typed twice')" \
  "select (s.started_at is not null)::text || ' ' || (s.lost_figures is not null)::text || ' ' || (b.voided_at is not null)::text from private.fin_link_sends s join private.fin_bills b on b.id = s.bill_id where b.id = '$b1'" "true true true"
b1="$(sendable S6)"
q "insert into private.fin_link_sends (link_id, organisation_id, bill_id) values ('$link', '$org', '$b1')" >/dev/null
next="$server select public.fin_send_next('$link', 'w', array['$b1']::uuid[])"
race "R55 two workers take the next bill" "$o1" "$next" "$o2" "$next" "select state || ' ' || tries from private.fin_link_sends where bill_id = '$b1'" "sending 1"
# paid there and here at the same moment: one payment, whichever is first
there() { echo "{\"id\": \"x-$1\", \"credit\": false, \"status\": \"$2\", \"supplier\": \"$1\", \"number\": \"$1\", \"bill_date\": \"$(q 'select current_date - 2')\", \"total\": \"700\", \"vat\": \"0\", \"owed\": \"0\", \"paid\": \"$3\", \"credited\": \"0\", \"accounts\": [\"food\"], \"print\": \"p\", \"payments\": [$4]}"; }
q "insert into private.fin_account_map (organisation_id, account_key, line, area) values ('$org', 'food', 'laundry', 'shared') on conflict do nothing; update private.fin_settings set payments_from = date_trunc('month', current_date - 60) where organisation_id = '$org'" >/dev/null
both() {
  taken "$1"
  q "$(go)" >/dev/null
  q "select public.fin_send_done('$sending', 'w', '{\"outcome\": \"sent\", \"there\": $(there "$1" approved 0 '')}'); update private.fin_links set read_worker = 'r', reading_until = now() + interval '10 minutes' where id = '$link'" >/dev/null
  seen="$(q "select updated_at from private.fin_bills where id = '$b1'")"
  here="select public.fin_pay_bills('$org', current_date - 1, 'bank', null, '[{\"bill_id\": \"$b1\", \"amount_pence\": 700, \"seen\": \"$seen\", \"in_books\": true}]')"
  comes="$server select public.fin_link_save_sent('$link', 'r', '[$(there "$1" paid 700 "{\"id\": \"p-$1\", \"on\": \"$(q 'select current_date - 1')\", \"pence\": 700}")]', now())"
}
once="select count(*) || ' ' || sum(amount_pence) || ' ' || (select count(*) from private.fin_link_payments y join private.fin_link_sends s on s.id = y.send_id where s.bill_id = p.bill_id) from private.fin_bill_payments p where reversed_at is null and bill_id ="
both S7
race "R56 a payment made in Xero is read as a person records the same one" "$o1" "$comes" "$o2" "$here" "$once '$b1' group by bill_id" "1 700 1"
both S8
race "R57 a person records a payment as the same one is read from Xero" "$o1" "$here" "$o2" "$comes" "$once '$b1' group by bill_id" "1 700 1"

if ((fails > 0)); then
  echo "$fails of 54 checks failed" >&2
  exit 1
fi
echo "RACE CHECKS PASSED (54/54)"

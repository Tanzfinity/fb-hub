-- Taventra Hub · minimum-wage age checks (owner approval 09/12/2026).
-- docs/superpowers/specs/2026-12-09-minimum-wage-checks-design.md.
-- payroll_checks blocks the export when an hourly rate on a paid day (approved time or paid
-- leave) is below the National Minimum Wage / National Living Wage for the person's age that
-- day, and warns when the date of birth or the apprenticeship year is unknown.
-- Fixed dates in March and April 2026 (rates from 01/04/2025 and 01/04/2026), and the change on 01/04/2027.
-- Self-rolling-back. success → "MINIMUM WAGE TESTS PASSED (14/14)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ust uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; t_hol uuid;
  people text[] := array['a22ok', 'a22low', 'turns21', 'cross_april', 'leave', 'app17', 'app20new',
                         'app20old', 'app20nostart', 'nodob', 'age15', 'salaried'];
  who jsonb := '{}';
  pn text; u uuid; m uuid; n int; ok boolean; passed int := 0;
  c_a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_st text := json_build_object('sub', ust, 'role', 'authenticated', 'aal', 'aal2')::text;
  f date := date '2026-03-25';
  t date := date '2026-04-20';
begin
  -- M1 The rates table and the helper are private
  if to_regclass('private.minimum_wage_rates') is null then
    raise exception 'MINIMUM WAGE TEST FAILED: M1 private.minimum_wage_rates does not exist';
  end if;
  if has_table_privilege('authenticated', 'private.minimum_wage_rates', 'select')
     or has_table_privilege('anon', 'private.minimum_wage_rates', 'select')
     or not (select c.relrowsecurity from pg_class c where c.oid = 'private.minimum_wage_rates'::regclass)
     or has_function_privilege('authenticated', 'private.minimum_wage_on(date, boolean, date, date)', 'execute')
     or has_function_privilege('anon', 'private.minimum_wage_on(date, boolean, date, date)', 'execute') then
    raise exception 'MINIMUM WAGE TEST FAILED: M1 rates table or helper is reachable';
  end if;
  passed := passed + 1;

  -- Fixture: business A (two properties) with every module, business B, a team member.
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'mw-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, ub, ust]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('MW Org A', 'mw-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('MW Org B', 'mw-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, mk.k from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota','time_attendance','hr_pay']) with ordinality mk(k, i)
  order by i
  on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  select id into t_hol from public.leave_types where organisation_id = org_a and system_key = 'holiday';
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, ust, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member';

  foreach pn in array people loop
    u := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
    values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'mw-' || pn || '-' || sfx || '@example.test', now(), now(), now());
    insert into public.memberships (organisation_id, user_id, role_id)
    select org_a, u, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member'
    returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, m, loc);
    who := who || jsonb_build_object(pn, m);
  end loop;

  -- Dates of birth (none for nodob)
  insert into private.staff_personal (membership_id, organisation_id, date_of_birth)
  select (who ->> x.k)::uuid, org_a, x.dob from (values
    ('a22ok', date '2003-06-01'), ('a22low', date '2003-06-01'), ('turns21', date '2005-04-10'),
    ('cross_april', date '2000-05-01'), ('leave', date '1995-01-01'), ('app17', date '2008-09-01'),
    ('app20new', date '2005-12-01'), ('app20old', date '2005-12-01'), ('app20nostart', date '2005-12-01'),
    ('age15', date '2011-01-01'), ('salaried', date '2005-12-01')) x(k, dob);
  -- Apprentices
  insert into public.staff_profiles (membership_id, organisation_id, employment_type, apprenticeship_start)
  select (who ->> x.k)::uuid, org_a, 'apprentice', x.s from (values
    ('app17', date '2025-09-01'), ('app20new', date '2026-01-06'), ('app20old', date '2025-02-01'),
    ('app20nostart', null::date)) x(k, s);
  -- Pay rates (pence per hour; salary per year)
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from)
  select org_a, (who ->> x.k)::uuid, x.ty, x.a, date '2025-01-01' from (values
    ('a22ok', 'hourly', 1271), ('a22low', 'hourly', 1270), ('turns21', 'hourly', 1100),
    ('cross_april', 'hourly', 1250), ('leave', 'hourly', 1000), ('app17', 'hourly', 800),
    ('app20new', 'hourly', 800), ('app20old', 'hourly', 800), ('app20nostart', 'hourly', 800),
    ('nodob', 'hourly', 900), ('age15', 'hourly', 500), ('salaried', 'salary', 2000000)) x(k, ty, a);
  -- Approved time: 06/04/2026 for everyone but leave and cross_april; extra days for two people
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org_a, loc, (who ->> pp.k)::uuid, d + time '09:00', d + time '15:00', 'manager', 'approved', 0
  from unnest(people) pp(k), (values (date '2026-04-06')) dd(d)
  where pp.k not in ('leave', 'cross_april', 'turns21')
  union all
  select org_a, loc, (who ->> 'turns21')::uuid, d + time '09:00', d + time '15:00', 'manager', 'approved', 0
  from generate_series(date '2026-04-06', date '2026-04-15', interval '1 day') g(d0), lateral (select g.d0::date as d) x
  union all
  select org_a, loc, (who ->> 'cross_april')::uuid, d + time '09:00', d + time '15:00', 'manager', 'approved', 0
  from (values (date '2026-03-30'), (date '2026-03-31'), (date '2026-04-01'), (date '2026-04-02')) v(d);
  -- A paid holiday day for "leave"
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.record_leave(org_a, (who ->> 'leave')::uuid, t_hol, date '2026-04-08', date '2026-04-08', 8);
  reset role;

  create temp table mw_out (severity text, check_key text, membership_id uuid, full_name text,
                            work_date date, detail int, p text) on commit drop;
  grant insert on mw_out to authenticated;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  insert into mw_out
    select c.*, (select x.key from jsonb_each_text(who) x where x.value::uuid = c.membership_id)
    from public.payroll_checks(org_a, f, t) c
    where c.check_key in ('below_minimum', 'min_wage_no_dob', 'apprentice_year');
  reset role;

  -- M2 Exactly the minimum is fine
  if exists (select 1 from mw_out where p = 'a22ok') then
    raise exception 'MINIMUM WAGE TEST FAILED: M2 a rate equal to the minimum was reported';
  end if;
  passed := passed + 1;

  -- M3 One penny below blocks, with the first day and the minimum
  select count(*) into n from mw_out where p = 'a22low' and severity = 'block' and check_key = 'below_minimum'
    and work_date = date '2026-04-06' and detail = 1271;
  if n <> 1 then raise exception 'MINIMUM WAGE TEST FAILED: M3 % lines for a22low: %', n,
    (select string_agg(check_key || ' ' || work_date || ' ' || detail, '; ') from mw_out where p = 'a22low'); end if;
  passed := passed + 1;

  -- M4 A 21st birthday in the period: blocked from the birthday at the adult rate
  select count(*) into n from mw_out where p = 'turns21' and severity = 'block' and check_key = 'below_minimum'
    and work_date = date '2026-04-10' and detail = 1271;
  if n <> 1 or (select count(*) from mw_out where p = 'turns21') <> 1 then
    raise exception 'MINIMUM WAGE TEST FAILED: M4 birthday: %',
      (select string_agg(check_key || ' ' || work_date || ' ' || detail, '; ') from mw_out where p = 'turns21');
  end if;
  passed := passed + 1;

  -- M5 1 April in the period: 1250 is above the 2025 rate (1221) and below the 2026 rate (1271)
  select count(*) into n from mw_out where p = 'cross_april' and severity = 'block' and check_key = 'below_minimum'
    and work_date = date '2026-04-01' and detail = 1271;
  if n <> 1 then raise exception 'MINIMUM WAGE TEST FAILED: M5 1 April: %',
    (select string_agg(check_key || ' ' || work_date || ' ' || detail, '; ') from mw_out where p = 'cross_april'); end if;
  passed := passed + 1;

  -- M6 A paid leave day at a low rate blocks
  select count(*) into n from mw_out where p = 'leave' and severity = 'block' and check_key = 'below_minimum'
    and work_date = date '2026-04-08' and detail = 1271;
  if n <> 1 then raise exception 'MINIMUM WAGE TEST FAILED: M6 paid leave day not checked'; end if;
  passed := passed + 1;

  -- M7 Apprentice under 19, and 19+ in the first year, on the apprentice rate: nothing
  if exists (select 1 from mw_out where p in ('app17', 'app20new')) then
    raise exception 'MINIMUM WAGE TEST FAILED: M7 apprentice rate wrongly reported';
  end if;
  passed := passed + 1;

  -- M8 Apprentice aged 20 after the first year: blocked at the 18-20 rate
  select count(*) into n from mw_out where p = 'app20old' and severity = 'block' and check_key = 'below_minimum'
    and work_date = date '2026-04-06' and detail = 1085;
  if n <> 1 then raise exception 'MINIMUM WAGE TEST FAILED: M8 apprentice after first year'; end if;
  passed := passed + 1;

  -- M9 Apprentice aged 20 with no start date: a warning, never a block
  select count(*) into n from mw_out where p = 'app20nostart' and severity = 'warn' and check_key = 'apprentice_year'
    and work_date = date '2026-04-06' and detail = 1085;
  if n <> 1 or exists (select 1 from mw_out where p = 'app20nostart' and severity = 'block') then
    raise exception 'MINIMUM WAGE TEST FAILED: M9 apprentice with no start date';
  end if;
  passed := passed + 1;

  -- M10 No date of birth warns; under 16 and salaried are never checked; the property filter applies
  select count(*) into n from mw_out where p = 'nodob' and severity = 'warn' and check_key = 'min_wage_no_dob'
    and work_date = date '2026-04-06' and detail = 1271;
  if n <> 1 or exists (select 1 from mw_out where p = 'nodob' and severity = 'block')
     or exists (select 1 from mw_out where p in ('age15', 'salaried')) then
    raise exception 'MINIMUM WAGE TEST FAILED: M10 no DOB / under 16 / salaried';
  end if;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select count(*) into n from public.payroll_checks(org_a, f, t, loc2) c
    where c.check_key in ('below_minimum', 'min_wage_no_dob', 'apprentice_year');
  reset role;
  if n <> 0 then raise exception 'MINIMUM WAGE TEST FAILED: M10 % lines for another property', n; end if;
  passed := passed + 1;

  -- M11 Another business and a team member get nothing
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  ok := false;
  begin perform * from public.payroll_checks(org_a, f, t);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'MINIMUM WAGE TEST FAILED: M11 another business'; end if;
  perform set_config('request.jwt.claims', c_st, true);
  set local role authenticated;
  ok := false;
  begin perform * from public.payroll_checks(org_a, f, t);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'MINIMUM WAGE TEST FAILED: M11 team member'; end if;
  passed := passed + 1;

  -- M12 The apprenticeship start date: readable and editable by signed-in users (RLS decides
  --     the rows), nothing for anonymous visitors
  if not has_column_privilege('authenticated', 'public.staff_profiles', 'apprenticeship_start', 'select')
     or not has_column_privilege('authenticated', 'public.staff_profiles', 'apprenticeship_start', 'update')
     or not has_column_privilege('authenticated', 'public.staff_profiles', 'apprenticeship_start', 'insert')
     or has_column_privilege('anon', 'public.staff_profiles', 'apprenticeship_start', 'select') then
    raise exception 'MINIMUM WAGE TEST FAILED: M12 apprenticeship_start grants';
  end if;
  passed := passed + 1;

  -- M13 The warning when a rate is saved: the same rules on the day it starts (or today, if that is later), nothing at
  --     or above the minimum, and only for people who may set pay after two-step sign-in
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  if public.pay_rate_minimum((who ->> 'a22ok')::uuid, 100, f) ->> 'check' is distinct from 'below_minimum'
     or public.pay_rate_minimum((who ->> 'nodob')::uuid, 100, f) ->> 'check' is distinct from 'min_wage_no_dob'
     or public.pay_rate_minimum((who ->> 'a22ok')::uuid, 100000, f) is not null
     or public.pay_rate_minimum((who ->> 'a22ok')::uuid,
          (public.pay_rate_minimum((who ->> 'a22ok')::uuid, 100, f) ->> 'minimum_pence')::int, f) is not null then
    raise exception 'MINIMUM WAGE TEST FAILED: M13 warnings'; end if;
  reset role;
  foreach pn in array array[c_b2, c_st, json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text] loop
    perform set_config('request.jwt.claims', pn, true);
    set local role authenticated;
    ok := false;
    begin perform public.pay_rate_minimum((who ->> 'a22ok')::uuid, 100, f);
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'MINIMUM WAGE TEST FAILED: M13 answered %', pn; end if;
  end loop;
  if has_function_privilege('anon', 'public.pay_rate_minimum(uuid, integer, date)', 'execute') then
    raise exception 'MINIMUM WAGE TEST FAILED: M13 anon can ask'; end if;
  passed := passed + 1;

  -- M14 The April 2027 rates start on 01/04/2027, not a day earlier
  if exists (
    select 1 from (values
      ('adult', date '2000-01-01', false, date '2027-03-31', 1271), ('adult', date '2000-01-01', false, date '2027-04-01', 1321),
      ('age_18_20', date '2008-01-01', false, date '2027-03-31', 1085), ('age_18_20', date '2008-01-01', false, date '2027-04-01', 1127),
      ('under_18', date '2010-01-01', false, date '2027-03-31', 800), ('under_18', date '2010-01-01', false, date '2027-04-01', 831),
      ('apprentice', date '2009-01-01', true, date '2027-03-31', 800), ('apprentice', date '2009-01-01', true, date '2027-04-01', 831)
    ) x(band, dob, app, d, want)
    left join lateral private.minimum_wage_on(x.dob, x.app, null, x.d) m on true
    where m.min_pence is distinct from x.want) then
    raise exception 'MINIMUM WAGE TEST FAILED: M14 April 2027 rates';
  end if;
  passed := passed + 1;

  raise exception 'MINIMUM WAGE TESTS PASSED (%/14)', passed;
end
$t$;

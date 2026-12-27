-- Taventra Hub · Finance Part 2, 1/9: what the first screens are worked out from.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 0A.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE VIEWS TESTS PASSED (12/12)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; d_kt uuid; d_rc uuid; m1 uuid; m2 uuid; j jsonb; p jsonb;
  v text; r text; k text; g date; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text; d text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        get stacked diagnostics d = pg_exception_detail;
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm || case when d ~ '^wages_hidden:' then ' ' || d else '' end;
      end;
    end $b$;
    -- For closing a month or giving out its wages: a warning that they would stay hidden is confirmed.
    create function pg_temp.accept(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text := pg_temp.as_user(p_uid, p_sql);
    begin
      return case when r ~ 'wages_hidden:' then pg_temp.as_user(p_uid, regexp_replace(p_sql, '[)]$', format(', p_hidden => %L)', split_part(r, 'wages_hidden:', 2)))) else r end;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ud, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  delete from public.departments where organisation_id in (org, org_b);
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Fin kitchen', 'kitchen') returning id into d_kt;

  -- People: ug is the general manager of Site A only; ud is a department manager in its kitchen.
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, x.u, r.id from (values (ug, 'general_manager'), (ud, 'department_manager')) x(u, k)
  join public.roles r on r.organisation_id = org and r.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, m.id, loc, case when m.user_id = ud then d_kt end
  from public.memberships m where m.organisation_id = org and m.user_id in (ug, ud);

  execute $f$
    -- A person with a rate (and a date of birth) at a property and department.
    create function pg_temp.person(p_org uuid, p_loc uuid, p_dep uuid, p_type text, p_pence int, p_dob date default null, p_emp text default 'full_time', p_start date default null)
    returns uuid language plpgsql as $b$
    declare u uuid := gen_random_uuid(); m uuid;
    begin
      insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
      values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'finp-' || u || '@example.test', now(), now(), now());
      insert into public.memberships (organisation_id, user_id, role_id)
      select p_org, u, r.id from public.roles r where r.organisation_id = p_org and r.key = 'team_member' returning id into m;
      insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary) values (p_org, m, p_loc, p_dep, true);
      insert into public.staff_profiles (membership_id, organisation_id, employment_type, start_date) values (m, p_org, p_emp, p_start)
      on conflict (membership_id) do update set employment_type = excluded.employment_type, start_date = excluded.start_date;
      if p_dob is not null then
        insert into private.staff_personal (membership_id, organisation_id, date_of_birth) values (m, p_org, p_dob)
        on conflict (membership_id) do update set date_of_birth = excluded.date_of_birth;
      end if;
      if p_type is not null then
        insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values (p_org, m, p_type, p_pence, '2024-01-01');
      end if;
      return m;
    end $b$;
    create function pg_temp.worked(p_m uuid, p_loc uuid, p_from timestamptz, p_hours numeric, p_status text default 'approved') returns void language sql as $b$
      insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, status, method)
      select m.organisation_id, p_loc, m.id, p_from, p_from + make_interval(mins => (p_hours * 60)::int), p_status, 'manager' from public.memberships m where m.id = p_m;
    $b$; $f$;

  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org, org_b]) o where status = 'available';
  foreach k in array array['staff', 'rota', 'time_attendance', 'hr_pay', 'finance'] loop
    insert into public.organisation_modules (organisation_id, module_key) values (org, k), (org_b, k) on conflict do nothing;
  end loop;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Fin desk', 'reception') returning id into d_rc;


  execute $f$
    -- One property (null: the business itself) as somebody reads it.
    create function pg_temp.sofar(p_uid uuid, p_org uuid, p_loc uuid, p_month date, p_which uuid) returns jsonb language plpgsql as $b$
    declare r text := pg_temp.as_user(p_uid, format('select public.fin_so_far(%L, %L, %L)', p_org, p_loc, p_month));
    begin
      if r like 'ERR:%' then return to_jsonb(r); end if;
      return (select x from jsonb_array_elements(r::jsonb -> 'places') x where (x ->> 'location_id') is not distinct from p_which::text);
    end $b$ $f$;

  -- Food and drink every day from 01/04/2026 to 20/06/2026: £100 on weekdays, £300 on Saturdays, never on Sundays. The 10th of
  -- June never arrived, and the business was closed on the 12th. Other days of June would have sales too.
  for g in select d::date from generate_series(date '2026-04-01', date '2026-06-20', interval '1 day') d loop
    if extract(isodow from g) < 7 and g not in ('2026-06-10', '2026-06-12') then
      insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence)
      values (org, loc, g, 'food_drink', 'manual', case when extract(isodow from g) = 6 then 30000 else 10000 end);
    end if;
  end loop;
  insert into private.fin_closed_days (organisation_id, location_id, day, reason) values (org, loc, '2026-06-12', 'Repairs');
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) values
    (org, loc2, '2026-06-02', 'rooms', 'manual', 70000), (org_b, loc_b, '2026-06-02', 'food_drink', 'manual', 99900);
  -- An hourly person (8 hours on the 5th, 6 on the 25th) and a salaried one (£30,000 a year)
  m1 := pg_temp.person(org, loc, d_kt, 'hourly', 1000);
  perform pg_temp.worked(m1, loc, '2026-06-05 09:00+01', 8), pg_temp.worked(m1, loc, '2026-06-25 09:00+01', 6);
  m2 := pg_temp.person(org, loc, d_rc, 'salary', 3000000);

  -- V1 properties and businesses are kept apart
  v := '';
  r := pg_temp.as_user(ub, format('select public.fin_so_far(%L, %L, %L)', org, loc, '2026-06-01')); if r not like 'ERR:42501%' then v := v || ' another business ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_so_far(%L, %L, %L)', org, loc2, '2026-06-01')); if r not like 'ERR:42501%' then v := v || ' another property ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_so_far(%L, null, %L)', org, '2026-06-01')); if r not like 'ERR:42501%' then v := v || ' the whole business ' || r; end if;
  r := pg_temp.as_user(ud, format('select public.fin_so_far(%L, %L, %L)', org, loc, '2026-06-01')); if r not like 'ERR:42501%' then v := v || ' no permission ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_so_far(%L, %L, %L)', org, loc, '2026-06-01'));
  if r like 'ERR:%' or r ~ loc2::text or jsonb_array_length(r::jsonb -> 'places') <> 1 then v := v || ' own property ' || left(r, 200); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('V1' || v); end if;

  -- V2 without pay access: that wages are hidden, and nothing that depends on them
  v := '';
  p := pg_temp.sofar(ug, org, loc, '2026-06-01', loc);
  if p -> 'wages' is distinct from 'null'::jsonb then v := v || ' wages ' || coalesce(p ->> 'wages', 'no key'); end if;
  if p::text ~ '(clock|employer|agency|minutes)' then v := v || ' words ' || p::text; end if;
  p := pg_temp.sofar(uo, org, loc, '2026-06-01', loc);
  if jsonb_typeof(p -> 'wages') is distinct from 'array' then v := v || ' owner ' || coalesce(p ->> 'wages', 'null'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('V2' || v); end if;

  -- V3 "See wage totals" is for closed months: it opens nothing in a month that is going on, for one person or for many
  v := '';
  perform set_config('request.jwt.claims', '', true);
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, id, 'finance.wage_totals' from public.roles where organisation_id = org and key = 'general_manager' on conflict do nothing;
  for k in select x from unnest(array['one', 'many']) x loop
    if k = 'many' then
      for i in 1..6 loop perform pg_temp.worked(pg_temp.person(org, loc, d_kt, 'hourly', 1000), loc, '2026-06-05 09:00+01', 1); end loop;
    end if;
    p := pg_temp.sofar(ug, org, loc, '2026-06-01', loc);
    if p -> 'wages' is distinct from 'null'::jsonb then v := v || ' ' || k || ' ' || (p ->> 'wages'); end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('V3' || v); end if;

  -- V4 a day without sales is named and is not £0. Nothing arrived from Monday the 22nd, so the 21st, a Sunday without sales as
  -- every Sunday, is the last day that is complete
  v := '';
  p := pg_temp.sofar(uo, org, loc, '2026-06-01', loc);
  if p ->> 'last_day' is distinct from '2026-06-21' then v := v || ' last ' || coalesce(p ->> 'last_day', 'null'); end if;
  if p -> 'missing' is distinct from '[{"day": "2026-06-10", "sales": ["sales_food_drink"]}]'::jsonb then v := v || ' missing ' || (p ->> 'missing'); end if;
  if p -> 'closed' is distinct from '["2026-06-12"]'::jsonb then v := v || ' closed ' || (p ->> 'closed'); end if;
  j := p -> 'streams' -> 0;
  -- 1 to 20 June: Saturdays the 6th, 13th and 20th; 15 weekdays less the 10th and the 12th
  if jsonb_array_length(p -> 'streams') <> 1 or j ->> 'line' <> 'sales_food_drink' or (j ->> 'pence')::bigint <> 3 * 30000 + 13 * 10000 then v := v || ' sales ' || (p ->> 'streams'); end if;
  if exists (select 1 from jsonb_array_elements(j -> 'days') d where d ->> 'day' = '2026-06-10') then v := v || ' a £0 day'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('V4' || v); end if;

  -- V5 without the second step of signing in, and without signing in
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_so_far(%L, %L, %L)', org, loc, '2026-06-01'), 'aal1'); if r not like 'ERR:42501%' then v := v || ' aal1 ' || r; end if;
  if has_function_privilege('anon', 'public.fin_so_far(uuid, uuid, date)', 'execute') then v := v || ' anon'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('V5' || v); end if;

  -- V6 the business's own week: an average for each weekday of the 13 weeks before, and none for too little history
  v := '';
  if j -> 'weekday' is distinct from '[10000, 10000, 10000, 10000, 10000, 30000, 0]'::jsonb then v := v || ' week ' || (j ->> 'weekday'); end if;
  p := pg_temp.sofar(uo, org, null, '2026-06-01', loc2);
  if p -> 'streams' -> 0 -> 'weekday' is distinct from 'null'::jsonb then v := v || ' little history ' || coalesce(p ->> 'streams', 'null'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('V6' || v); end if;

  -- V7 wages up to the last day with sales: hours of the 5th and not of the 25th, and 21 of the 30 days of a salary
  v := '';
  p := pg_temp.sofar(uo, org, loc, '2026-06-01', loc);
  select x ->> 'pence' into r from jsonb_array_elements(p -> 'wages') x where x ->> 'line' = 'wages' and x ->> 'area' = 'food_drink';
  if r is distinct from (8 * 1000 + 6 * 1000)::text then v := v || ' hours ' || coalesce(r, 'null'); end if;
  select x ->> 'pence' into r from jsonb_array_elements(p -> 'wages') x where x ->> 'line' = 'wages' and x ->> 'area' = 'rooms';
  if r is distinct from '175000' then v := v || ' salary ' || coalesce(r, 'null'); end if;
  -- employer costs with 21/30 of each limit: 15% above £291.90, and 3% above £364.00
  select x ->> 'pence' into r from jsonb_array_elements(p -> 'wages') x where x ->> 'line' = 'employer_costs' and x ->> 'area' = 'rooms';
  if r is distinct from '26030' then v := v || ' employer ' || coalesce(r, 'null'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('V7' || v); end if;

  -- V8 up to the last day of the month is the month itself, to the penny, for every part and line
  v := '';
  select string_agg(x::text, ', ') into r from (
    (select * from private.fin_wage_rows(org, loc, '2026-06-01') except select * from private.fin_wage_rows_to(org, loc, '2026-06-01', null, '2026-06-30'))
    union all (select * from private.fin_wage_rows_to(org, loc, '2026-06-01', null, '2026-06-30') except select * from private.fin_wage_rows(org, loc, '2026-06-01'))) x;
  if r is not null then v := v || ' differs ' || r; end if;
  if exists (select 1 from private.fin_wage_rows_to(org, loc, '2026-06-01', null, '2026-05-31')) then v := v || ' before the month'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('V8' || v); end if;

  -- V9 the whole business: every property, and the business itself; a month typed by hand has no days
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_so_far(%L, null, %L)', org, '2026-06-01'));
  if r like 'ERR:%' or jsonb_array_length(r::jsonb -> 'places') <> 3 then v := v || ' places ' || left(r, 300); end if;
  perform set_config('request.jwt.claims', '', true);
  insert into private.fin_sources (organisation_id, location_id, figure, owner) values (org, loc2, 'sales_rooms', 'typed');
  insert into private.fin_sales (organisation_id, location_id, figure, month, net_pence) values (org, loc2, 'sales_rooms', '2026-06-01', 123400);
  p := pg_temp.sofar(uo, org, null, '2026-06-01', loc2);
  if p -> 'streams' is distinct from '[]'::jsonb then v := v || ' typed ' || coalesce(p ->> 'streams', 'null'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('V9' || v); end if;

  -- V10 the current month never counts today, and a month to come has no days yet
  v := '';
  p := pg_temp.sofar(uo, org, loc, date_trunc('month', private.org_today(org))::date, loc);
  if (p ->> 'last_day')::date >= private.org_today(org) then v := v || ' today ' || (p ->> 'last_day'); end if;
  g := (date_trunc('month', private.org_today(org)) + interval '1 month')::date;
  p := pg_temp.sofar(uo, org, loc, g, loc);
  if (p ->> 'last_day')::date >= g then v := v || ' to come ' || (p ->> 'last_day'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('V10' || v); end if;

  -- V11 the new settings: how they start, what is refused, and who can change them
  v := '';
  j := pg_temp.as_user(uo, format('select public.fin_setup(%L)', org))::jsonb -> 'settings';
  if (j ->> 'needs_you_from_pence')::int is distinct from 25000 or j -> 'site_profit_leaves_out' is distinct from '["property"]'::jsonb or j -> 'first_views' is distinct from '{}'::jsonb then v := v || ' start ' || j::text; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"needs_you_from_pence": 50000, "site_profit_leaves_out": ["shared", "property"]}')); if r <> '' then v := v || ' save ' || r; end if;
  j := pg_temp.as_user(uo, format('select public.fin_setup(%L)', org))::jsonb -> 'settings';
  if (j ->> 'needs_you_from_pence')::int is distinct from 50000 or j -> 'site_profit_leaves_out' is distinct from '["shared", "property"]'::jsonb then v := v || ' kept ' || j::text; end if;
  foreach k in array array['{"needs_you_from_pence": -1}', '{"needs_you_from_pence": null}', '{"site_profit_leaves_out": ["wages"]}', '{"site_profit_leaves_out": null}'] loop
    r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, k)); if r not like 'ERR:22023%' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  r := pg_temp.as_user(ug, format('select public.fin_save_settings(%L, %L)', org, '{"needs_you_from_pence": 1}')); if r not like 'ERR:42501%' then v := v || ' manager ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('V11' || v); end if;

  -- V12 a first screen for a role of this business only, and one of the four
  v := '';
  select id::text into k from public.roles where organisation_id = org and key = 'general_manager';
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, jsonb_build_object('first_views', jsonb_build_object(k, 'week')))); if r <> '' then v := v || ' save ' || r; end if;
  j := pg_temp.as_user(ug, format('select public.fin_setup(%L)', org))::jsonb -> 'settings' -> 'first_views';
  if j is distinct from jsonb_build_object(k, 'week') then v := v || ' kept ' || coalesce(j::text, 'null'); end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, jsonb_build_object('first_views', jsonb_build_object(k, 'everything')))); if r not like 'ERR:22023%' then v := v || ' unknown ' || r; end if;
  select id::text into k from public.roles where organisation_id = org_b and key = 'general_manager';
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, jsonb_build_object('first_views', jsonb_build_object(k, 'week')))); if r not like 'ERR:22023%' then v := v || ' another business ' || r; end if;
  foreach k in array array['[]', 'null', '"week"', '{"nobody": "week"}'] loop
    r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"first_views": ' || k || '}')); if r not like 'ERR:22023%' then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('V12' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE VIEWS TESTS: % of 12 checks passed. Failed: %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE VIEWS TESTS PASSED (%/12)', passed;
end $t$;

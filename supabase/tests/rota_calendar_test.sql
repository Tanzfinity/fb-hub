-- Taventra Hub · Rota R5 planning calendar tests: who sees and changes opening
-- hours, time bands, events, budgets, forecasts and comments; locking a week
-- stops every change to its shifts; isolation between organisations.
-- Self-rolling-back. success → "ROTA CALENDAR TESTS PASSED". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; kitchen uuid; mm uuid; mk uuid; s1 uuid; cm uuid;
  n int; ok boolean; passed int := 0; msg text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal1')::text;
  mon date := (date_trunc('week', (now() at time zone 'Europe/London'))::date + 14);
  t0 timestamptz := ((date_trunc('week', (now() at time zone 'Europe/London'))::date + 15)::timestamp + interval '9 hours') at time zone 'Europe/London';
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'rc-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uk, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Calendar A', 'rc-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_a
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Calendar B', 'rc-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_b, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_b
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota']) with ordinality m(m, i)
  order by i on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into kitchen;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'department_manager'), (uk, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, kitchen), (org_a, mk, loc, kitchen);

  -- C1 The calendar, budgets and the forecast cover the whole property, so only people who plan all of
  --    it set them (20261222210030, 20261223220040); a department's manager still comments. Budgets
  --    record who changed them
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin insert into public.rota_events (organisation_id, location_id, kind, name, starts_on, ends_on) values (org_a, loc, 'blackout', 'Christmas', mon, mon + 2);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ROTA CALENDAR TEST FAILED: C1 a kitchen manager set a blackout for the property'; end if;
  insert into public.rota_comments (organisation_id, location_id, day, membership_id, body) values (org_a, loc, mon, mk, 'Ask about cover') returning id into cm;
  ok := false;
  begin insert into public.rota_budgets (organisation_id, location_id, week_start, hours_budget) values (org_a, loc, mon, 1);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ROTA CALENDAR TEST FAILED: C1 a kitchen manager set the property''s budget'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.rota_opening_hours (organisation_id, location_id, weekday, opens_at, closes_at) values (org_a, loc, 1, '11:00', '23:00');
  insert into public.rota_time_bands (organisation_id, location_id, name, starts_at, ends_at) values (org_a, loc, 'Dinner', '17:00', '22:00');
  insert into public.rota_events (organisation_id, location_id, kind, name, starts_on, ends_on) values (org_a, loc, 'blackout', 'Christmas', mon, mon + 2);
  insert into public.rota_budgets (organisation_id, location_id, week_start, hours_budget, cost_budget_pence) values (org_a, loc, mon, 120, 150000);
  insert into public.rota_forecasts (organisation_id, location_id, day, covers) values (org_a, loc, mon, 140);
  reset role;
  if (select updated_by from public.rota_budgets where location_id = loc) <> uo then
    raise exception 'ROTA CALENDAR TEST FAILED: C1 budget change not recorded';
  end if;
  passed := passed + 1;

  -- C2 A team member sees opening hours, time bands and blackout dates, but no budgets, forecasts or comments
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select (select count(*) from public.rota_opening_hours) + (select count(*) from public.rota_time_bands)
       + (select count(*) from public.rota_events) into n;
  if n <> 3 then raise exception 'ROTA CALENDAR TEST FAILED: C2 team member sees % shared rows (expected 3)', n; end if;
  select (select count(*) from public.rota_budgets) + (select count(*) from public.rota_forecasts)
       + (select count(*) from public.rota_comments) + (select count(*) from public.rota_week_locks) into n;
  reset role;
  if n <> 0 then raise exception 'ROTA CALENDAR TEST FAILED: C2 team member sees % manager rows', n; end if;
  passed := passed + 1;

  -- C3 A team member cannot change the calendar
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin insert into public.rota_events (organisation_id, location_id, kind, name, starts_on, ends_on) values (org_a, loc, 'event', 'Party', mon, mon);
  exception when insufficient_privilege then ok := true; end;
  update public.rota_time_bands set name = 'Changed' where location_id = loc;
  reset role;
  if not ok or (select name from public.rota_time_bands where location_id = loc) <> 'Dinner' then
    raise exception 'ROTA CALENDAR TEST FAILED: C3 team member changed the calendar';
  end if;
  passed := passed + 1;

  -- C4 A department manager (no rota.lock) cannot lock a week
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin insert into public.rota_week_locks (organisation_id, location_id, week_start) values (org_a, loc, mon);
  exception when insufficient_privilege then ok := true; end;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, kitchen, mk, t0, t0 + interval '8 hours') returning id into s1;
  reset role;
  if not ok then raise exception 'ROTA CALENDAR TEST FAILED: C4 department manager locked a week'; end if;
  passed := passed + 1;

  -- C5 Once the owner locks the week, nobody can add, change or remove its shifts
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.rota_week_locks (organisation_id, location_id, week_start) values (org_a, loc, mon);
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  n := 0;
  begin update public.shifts set ends_at = t0 + interval '9 hours' where id = s1;
  exception when others then get stacked diagnostics msg = message_text; if msg like 'This week is locked%' then n := n + 1; end if; end;
  begin delete from public.shifts where id = s1;
  exception when others then get stacked diagnostics msg = message_text; if msg like 'This week is locked%' then n := n + 1; end if; end;
  begin insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
        values (org_a, loc, kitchen, mm, t0 + interval '1 day', t0 + interval '1 day 4 hours');
  exception when others then get stacked diagnostics msg = message_text; if msg like 'This week is locked%' then n := n + 1; end if; end;
  -- Even a change that alters nothing is refused
  begin update public.shifts set starts_at = starts_at where id = s1;
  exception when others then get stacked diagnostics msg = message_text; if msg like 'This week is locked%' then n := n + 1; end if; end;
  reset role;
  if n <> 4 then raise exception 'ROTA CALENDAR TEST FAILED: C5 locked week changed (% of 4 refused)', n; end if;
  passed := passed + 1;

  -- C6 Unlocking (owner) allows changes again; a department manager cannot unlock
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  delete from public.rota_week_locks where location_id = loc;
  reset role;
  if not exists (select 1 from public.rota_week_locks where location_id = loc) then
    raise exception 'ROTA CALENDAR TEST FAILED: C6 department manager unlocked the week';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  delete from public.rota_week_locks where location_id = loc;
  update public.shifts set ends_at = t0 + interval '9 hours' where id = s1;
  reset role;
  if (select ends_at from public.shifts where id = s1) <> t0 + interval '9 hours' then
    raise exception 'ROTA CALENDAR TEST FAILED: C6 change after unlocking failed';
  end if;
  passed := passed + 1;

  -- C7 Only the author removes a comment
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  delete from public.rota_comments where id = cm;
  reset role;
  if not exists (select 1 from public.rota_comments where id = cm) then
    raise exception 'ROTA CALENDAR TEST FAILED: C7 someone else removed a comment';
  end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  delete from public.rota_comments where id = cm;
  reset role;
  if exists (select 1 from public.rota_comments where id = cm) then
    raise exception 'ROTA CALENDAR TEST FAILED: C7 author could not remove their comment';
  end if;
  passed := passed + 1;

  -- C8 Another organisation sees nothing; no anon access
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select (select count(*) from public.rota_opening_hours where organisation_id = org_a)
       + (select count(*) from public.rota_time_bands where organisation_id = org_a)
       + (select count(*) from public.rota_events where organisation_id = org_a)
       + (select count(*) from public.rota_budgets where organisation_id = org_a)
       + (select count(*) from public.rota_forecasts where organisation_id = org_a) into n;
  ok := false;
  begin insert into public.rota_budgets (organisation_id, location_id, week_start, hours_budget) values (org_a, loc, mon + 7, 1);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if n <> 0 or not ok
     or has_table_privilege('anon', 'public.rota_events', 'select')
     or has_table_privilege('anon', 'public.rota_budgets', 'select') then
    raise exception 'ROTA CALENDAR TEST FAILED: C8 cross-organisation access (%)', n;
  end if;
  passed := passed + 1;

  -- C9 A locked week does not stop the property being removed
  insert into public.rota_week_locks (organisation_id, location_id, week_start) values (org_a, loc, mon);
  delete from public.locations where id = loc;
  if exists (select 1 from public.shifts where location_id = loc) then
    raise exception 'ROTA CALENDAR TEST FAILED: C9 shifts left after removing the property';
  end if;
  passed := passed + 1;

  raise exception 'ROTA CALENDAR TESTS PASSED (%/9)', passed;
end;
$t$;

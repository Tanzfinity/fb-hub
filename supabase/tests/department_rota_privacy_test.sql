-- Taventra Hub · Department limits on the rota and briefings (department home, 22/12/2026).
-- Someone who runs one department must not read or change another department's under-18s,
-- drafts, published versions, override reasons, comments, tags or briefings, nor the
-- property's budgets and forecast. Owner, general manager, duty manager and whole-property
-- managers are unchanged; another business gets nothing.
-- Every check runs even when an earlier one fails, and the failures are listed together.
-- Self-rolling-back. success → "DEPARTMENT ROTA PRIVACY TESTS PASSED". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid();   -- owner
  ugm uuid := gen_random_uuid();  -- general manager
  udu uuid := gen_random_uuid();  -- duty manager
  uwp uuid := gen_random_uuid();  -- department manager role, whole-property assignment
  urm uuid := gen_random_uuid();  -- restaurant manager (the default Department Manager)
  utw uuid := gen_random_uuid();  -- runs the restaurant and the kitchen
  uhc uuid := gen_random_uuid();  -- head chef, kitchen
  usu uuid := gen_random_uuid();  -- supervisor, restaurant
  utm uuid := gen_random_uuid();  -- waiter (team member, restaurant), 17
  uck uuid := gen_random_uuid();  -- cook (team member, kitchen), turns 18 mid-week
  ucv uuid := gen_random_uuid();  -- kitchen porter covering in the restaurant, 17
  uno uuid := gen_random_uuid();  -- team member with no department, 17
  ux uuid := gen_random_uuid();   -- another business's owner
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; rest uuid; kit uuid;
  m jsonb; c jsonb := '{}'; fails text[] := '{}'; passed int := 0; got text; n int;
  tag uuid; b_rest uuid; b_kit uuid; b_prop uuid; b_all uuid;
  s_rest uuid; s_kit uuid; s_move uuid; s_gone uuid; s_cov uuid;
  tz constant text := 'Europe/London';
  mon date := date_trunc('week', (now() at time zone 'Europe/London'))::date + 14;
  r record;
begin
  -- Runs one query as someone and returns its single value as text, or 'ERR <sqlstate>'.
  execute $f$
    create function pg_temp.ask(p_claims text, p_sql text) returns text language plpgsql as $b$
    declare v text; v_state text;
    begin
      perform set_config('request.jwt.claims', p_claims, true);
      set local role authenticated;
      execute p_sql into v;
      reset role;
      return coalesce(v, '');
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate;
      return 'ERR ' || v_state;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'dp-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ugm, udu, uwp, urm, utw, uhc, usu, utm, uck, ucv, uno, ux]) x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  select jsonb_object_agg(k, json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal1')::text) into c
  from (values ('owner', uo), ('gm', ugm), ('duty', udu), ('whole', uwp), ('rm', urm), ('two', utw),
               ('chef', uhc), ('sup', usu), ('tm', utm), ('other', ux)) v(k, u);

  perform set_config('request.jwt.claims', c ->> 'owner', true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Dept A', 'dp-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c ->> 'other', true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Dept B', 'dp-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, x.k from unnest(array[org_a, org_b]) o
  cross join unnest(array['staff', 'rota', 'briefings', 'reporting', 'hr_pay']) with ordinality x(k, i)
  order by x.i on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Dining', 'foh') returning id into rest;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Hot kitchen', 'kitchen') returning id into kit;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, v.u, ro.id
  from (values (ugm, 'general_manager'), (udu, 'duty_manager'), (uwp, 'department_manager'), (urm, 'department_manager'),
               (utw, 'department_manager'), (uhc, 'head_chef'), (usu, 'supervisor'), (utm, 'team_member'),
               (uck, 'team_member'), (ucv, 'team_member'), (uno, 'team_member')) v(u, k)
  join public.roles ro on ro.organisation_id = org_a and ro.key = v.k;
  select jsonb_object_agg(user_id, id) into m from public.memberships where organisation_id = org_a;
  if (select count(*) from jsonb_object_keys(m)) <> 12 then raise exception 'DEPARTMENT ROTA PRIVACY TEST FAILED: fixture roles missing'; end if;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, (m ->> v.u::text)::uuid, loc, v.d
  from (values (ugm, null::uuid), (udu, null), (uwp, null), (urm, rest), (utw, rest), (utw, kit), (uhc, kit),
               (usu, rest), (utm, rest), (uck, kit), (ucv, kit), (uno, null)) v(u, d);
  insert into private.staff_personal (membership_id, organisation_id, date_of_birth)
  select (m ->> v.u::text)::uuid, org_a, v.dob
  from (values (utm, (mon - interval '17 years 100 days')::date), (uck, (mon + 3 - interval '18 years')::date),
               (ucv, (mon - interval '17 years 100 days')::date), (uno, (mon - interval '17 years 100 days')::date)) v(u, dob);

  -- The rota: the owner adds and publishes, then changes things without publishing again.
  perform set_config('request.jwt.claims', c ->> 'owner', true);
  set local role authenticated;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, notes)
  values (org_a, loc, rest, (m ->> utm::text)::uuid, (mon + time '10:00') at time zone tz, (mon + time '16:00') at time zone tz, 'rest note') returning id into s_rest;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, notes)
  values (org_a, loc, kit, (m ->> uck::text)::uuid, (mon + time '10:00') at time zone tz, (mon + time '16:00') at time zone tz, 'kit secret') returning id into s_kit;
  insert into public.shifts (organisation_id, location_id, department_id, starts_at, ends_at, notes)
  values (org_a, loc, kit, (mon + 1 + time '10:00') at time zone tz, (mon + 1 + time '16:00') at time zone tz, 'moved') returning id into s_move;
  insert into public.shifts (organisation_id, location_id, department_id, starts_at, ends_at, notes)
  values (org_a, loc, kit, (mon + 2 + time '10:00') at time zone tz, (mon + 2 + time '16:00') at time zone tz, 'removed kitchen') returning id into s_gone;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, notes)
  values (org_a, loc, rest, (m ->> ucv::text)::uuid, (mon + 3 + time '10:00') at time zone tz, (mon + 3 + time '16:00') at time zone tz, 'cover') returning id into s_cov;
  perform public.publish_rota(org_a, loc, mon);
  reset role;
  update public.rota_publications set published_at = now() - interval '2 hours' where organisation_id = org_a;
  perform set_config('request.jwt.claims', c ->> 'owner', true);
  set local role authenticated;
  update public.shifts set department_id = rest where id = s_move;   -- kitchen → restaurant
  update public.shifts set notes = 'kit secret draft' where id = s_kit;
  delete from public.shifts where id = s_gone;
  reset role;

  -- 1 Under-18s: only the people someone plans ----------------------------------------------
  for r in select * from (values
    ('rm',    array[utm, ucv, uno]), ('chef', array[uck, ucv, uno]), ('two', array[utm, uck, ucv, uno]),
    ('whole', array[utm, uck, ucv, uno]), ('duty', array[utm, uck, ucv, uno]), ('gm', array[utm, uck, ucv, uno]),
    ('owner', array[utm, uck, ucv, uno])) v(who, want)
  loop
    got := pg_temp.ask(c ->> r.who, format('select string_agg(distinct membership_id::text, %L order by membership_id::text) from public.rota_young_workers(%L, %L, %L)', ',', org_a, mon, mon + 6));
    if got is distinct from (select string_agg(m ->> x::text, ',' order by m ->> x::text) from unnest(r.want) x) then
      fails := fails || format('young workers seen by %s', r.who);
    else passed := passed + 1; end if;
  end loop;
  foreach got in array array['sup', 'tm', 'other'] loop
    if pg_temp.ask(c ->> got, format('select count(*) from public.rota_young_workers(%L, %L, %L)', org_a, mon, mon + 6)) <> 'ERR 42501' then
      fails := fails || format('young workers not refused to %s', got);
    else passed := passed + 1; end if;
  end loop;

  -- 2 No birthday can be read from the dates: the cook turns 18 on the Thursday --------------
  got := pg_temp.ask(c ->> 'chef', format('select string_agg(band || %L || (from_date - %L::date) || %L || (to_date - %L::date), %L) from public.rota_young_workers(%L, %L, %L) where membership_id = %L',
    ' ', mon, '-', mon, ';', org_a, mon - 14, mon + 20, m ->> uck::text));
  if got is distinct from 'u18 -14-6' then fails := fails || format('birthday readable from a range (%s)', got); else passed := passed + 1; end if;
  got := '';
  for n in 0..7 loop
    got := got || pg_temp.ask(c ->> 'chef', format('select count(*) from public.rota_young_workers(%L, %L, %L) where membership_id = %L', org_a, mon + n, mon + n, m ->> uck::text));
  end loop;
  if got <> '11111110' then fails := fails || format('birthday readable by asking day by day (%s)', got); else passed := passed + 1; end if;

  -- 3 Edit history ----------------------------------------------------------------------------
  for r in select * from (values
    ('rm', s_rest, 'some'), ('rm', s_cov, 'some'), ('rm', s_kit, 'none'), ('rm', s_gone, 'none'), ('rm', s_move, 'none'),
    ('chef', s_rest, 'none'), ('chef', s_kit, 'some'), ('chef', s_gone, 'some'), ('chef', s_move, 'one'),
    ('two', s_move, 'all'), ('two', s_kit, 'all'), ('whole', s_move, 'all'), ('duty', s_gone, 'all'),
    ('gm', s_kit, 'all'), ('owner', s_kit, 'all'), ('sup', s_rest, 'none'), ('sup', s_kit, 'none'),
    ('tm', s_rest, 'none'), ('other', s_rest, 'none')) v(who, s, want)
  loop
    got := pg_temp.ask(c ->> r.who, format('select count(*) from public.shift_history where shift_id = %L', r.s));
    select count(*) into n from public.shift_history where shift_id = r.s;
    if not (case r.want when 'none' then got = '0' when 'one' then got = '1' when 'all' then got = n::text and n > 0
                       else got ~ '^[1-9]' end) then
      fails := fails || format('history: %s sees %s of %s rows (%s)', r.who, got, n, r.want);
    else passed := passed + 1; end if;
  end loop;

  -- 4 Published versions: full snapshots for whole-property people only ------------------------
  for r in select * from (values ('rm', '0'), ('chef', '0'), ('two', '0'), ('sup', '0'), ('tm', '0'), ('other', '0'),
                                 ('whole', '1'), ('duty', '1'), ('gm', '1'), ('owner', '1')) v(who, want)
  loop
    got := pg_temp.ask(c ->> r.who, format('select count(*) from public.rota_publications where organisation_id = %L', org_a));
    if got <> r.want then fails := fails || format('publications table: %s sees %s', r.who, got); else passed := passed + 1; end if;
  end loop;
  -- (who, distinct notes in the versions they get, whole property?)
  for r in select * from (values
    ('rm', 'cover,rest note', 'false'), ('chef', 'kit secret,moved,removed kitchen', 'false'),
    ('two', 'cover,kit secret,moved,removed kitchen,rest note', 'false'),
    ('whole', 'cover,kit secret,moved,removed kitchen,rest note', 'true'),
    ('owner', 'cover,kit secret,moved,removed kitchen,rest note', 'true')) v(who, want, whole)
  loop
    got := pg_temp.ask(c ->> r.who, format('select string_agg(distinct e ->> %L, %L order by e ->> %L) || %L || bool_and(p.whole_property)::text from public.rota_publication_versions(%L, %L, %L) p, jsonb_array_elements(p.snapshot) e',
      'notes', ',', 'notes', '|', org_a, loc, mon));
    if got is distinct from r.want || '|' || r.whole then fails := fails || format('published versions: %s got %s', r.who, got); else passed := passed + 1; end if;
  end loop;
  foreach got in array array['sup', 'tm', 'other'] loop
    if pg_temp.ask(c ->> got, format('select count(*) from public.rota_publication_versions(%L, %L, %L)', org_a, loc, mon)) <> 'ERR 42501' then
      fails := fails || format('published versions not refused to %s', got);
    else passed := passed + 1; end if;
  end loop;
  -- The kitchen publishing again adds no version for the restaurant, and adds one for the kitchen
  -- (the moved shift goes back first: a snapshot holds every department's shifts as they stand)
  update public.shifts set department_id = kit where id = s_move;
  got := pg_temp.ask(c ->> 'chef', format('select 1 from public.publish_rota(%L, %L, %L)', org_a, loc, mon));
  got := pg_temp.ask(c ->> 'rm', format('select count(*) || %L || count(new_count) from public.rota_publication_versions(%L, %L, %L)', '/', org_a, loc, mon))
      || ' ' || pg_temp.ask(c ->> 'chef', format('select count(*) from public.rota_publication_versions(%L, %L, %L)', org_a, loc, mon));
  if got <> '1/0 2' then fails := fails || format('another department''s publishing shows (%s)', got); else passed := passed + 1; end if;

  -- 5 Reverting still works on their own department and leaves the others alone -----------------
  got := pg_temp.ask(c ->> 'rm', format('with u as (update public.shifts set notes = %L where id = %L returning 1) select count(*) from u', 'rest draft', s_rest));
  update public.shifts set notes = 'kit draft again' where id = s_kit;
  got := pg_temp.ask(c ->> 'rm', format('select 1 from public.revert_rota_week(%L, %L, %L)', org_a, loc, mon));
  select (select notes from public.shifts where id = s_rest) || ',' || (select notes from public.shifts where id = s_kit) into got;
  if got is distinct from 'rest note,kit draft again' then fails := fails || format('revert by the restaurant manager (%s)', got); else passed := passed + 1; end if;

  -- 6 Override reasons --------------------------------------------------------------------------
  insert into public.rota_overrides (organisation_id, location_id, shift_id, membership_id, shift_date, rule, reason, context, overridden_by) values
    (org_a, loc, s_rest, (m ->> utm::text)::uuid, mon, 'rest_between', 'R shift', 'save', uo),
    (org_a, loc, s_kit, (m ->> uck::text)::uuid, mon, 'rest_between', 'K shift', 'save', uo),
    (org_a, loc, s_gone, null, mon, 'rest_between', 'gone', 'save', uo),
    (org_a, loc, s_kit, (m ->> uck::text)::uuid, mon, 'break', 'mine', 'save', urm),
    (org_a, loc, null, (m ->> utm::text)::uuid, mon, 'over_48_week', 'R person', 'publish', uo),
    (org_a, loc, null, (m ->> uck::text)::uuid, mon, 'over_48_week', 'K person', 'publish', uo),
    (org_a, loc, null, null, mon, 'understaffed', 'property', 'publish', uo);
  for r in select * from (values
    ('rm', 'mine,R person,R shift'), ('chef', 'K person,K shift,mine'), ('two', 'K person,K shift,mine,R person,R shift'),
    ('sup', ''), ('tm', ''), ('other', ''),
    ('whole', 'gone,K person,K shift,mine,property,R person,R shift'), ('duty', 'gone,K person,K shift,mine,property,R person,R shift'),
    ('gm', 'gone,K person,K shift,mine,property,R person,R shift'), ('owner', 'gone,K person,K shift,mine,property,R person,R shift')) v(who, want)
  loop
    got := pg_temp.ask(c ->> r.who, 'select string_agg(reason, '','' order by lower(reason) collate "C") from public.rota_overrides');
    if got <> r.want then fails := fails || format('override reasons: %s sees [%s]', r.who, got); else passed := passed + 1; end if;
  end loop;

  -- Publishing learns which checks have a reason, but no personal check of another department's people
  insert into public.rota_overrides (organisation_id, location_id, shift_id, membership_id, shift_date, rule, reason, context, overridden_by)
  values (org_a, loc, s_kit, (m ->> uck::text)::uuid, mon, 'under_16', 'personal', 'save', uo);
  for r in select * from (values ('rm', 'break,over_48_week,rest_between,understaffed'), ('chef', 'break,over_48_week,rest_between,under_16,understaffed'),
                                 ('owner', 'break,over_48_week,rest_between,under_16,understaffed'), ('sup', 'ERR 42501'), ('other', 'ERR 42501')) v(who, want)
  loop
    got := pg_temp.ask(c ->> r.who, format('select string_agg(distinct rule, %L order by rule) from public.rota_overridden_checks(%L, %L, %L, %L)', ',', org_a, loc, mon, mon + 6));
    if got <> r.want then fails := fails || format('overridden checks: %s gets [%s]', r.who, got); else passed := passed + 1; end if;
  end loop;

  -- 7 Budgets and the forecast: whole-property people only -------------------------------------
  insert into public.rota_budgets (organisation_id, location_id, week_start, hours_budget, cost_budget_pence) values (org_a, loc, mon, 120, 150000);
  insert into public.rota_forecasts (organisation_id, location_id, day, covers, sales_pence, note) values
    (org_a, loc, mon, 140, 420000, 'Chef away'), (org_a, loc, mon + 1, null, 100, 'No covers'), (org_a, loc2, mon, 55, 1, null);
  for r in select * from (values ('rm', '0/0'), ('chef', '0/0'), ('two', '0/0'), ('sup', '0/0'), ('tm', '0/0'), ('other', '0/0'),
                                 ('whole', '1/2'), ('duty', '1/2'), ('gm', '1/2'), ('owner', '1/3')) v(who, want)
  loop
    got := pg_temp.ask(c ->> r.who, 'select (select count(*) from public.rota_budgets) || ''/'' || (select count(*) from public.rota_forecasts)');
    if got <> r.want then fails := fails || format('budgets/forecasts: %s sees %s', r.who, got); else passed := passed + 1; end if;
  end loop;
  for r in select * from (values ('rm', false), ('chef', false), ('whole', true), ('duty', true), ('gm', true), ('owner', true)) v(who, may) loop
    n := 0;
    got := pg_temp.ask(c ->> r.who, format('insert into public.rota_budgets (organisation_id, location_id, week_start, hours_budget) values (%L, %L, %L, 1) returning 1', org_a, loc, mon + 7));
    n := n + (got = '1')::int;
    got := pg_temp.ask(c ->> r.who, format('insert into public.rota_forecasts (organisation_id, location_id, day, covers) values (%L, %L, %L, 1) returning 1', org_a, loc, mon + 7));
    n := n + (got = '1')::int;
    got := pg_temp.ask(c ->> r.who, format('with u as (update public.rota_budgets set hours_budget = 2 where week_start = %L and location_id = %L returning 1) select count(*) from u', mon, loc));
    n := n + (got = '1')::int;
    got := pg_temp.ask(c ->> r.who, format('with u as (delete from public.rota_forecasts where day = %L and location_id = %L returning 1) select count(*) from u', mon + 7, loc));
    n := n + (got = '1')::int;
    if n <> (case when r.may then 4 else 0 end) then fails := fails || format('budget/forecast changes by %s: %s of 4', r.who, n); else passed := passed + 1; end if;
    delete from public.rota_budgets where organisation_id = org_a and week_start = mon + 7;
    delete from public.rota_forecasts where organisation_id = org_a and day = mon + 7;
  end loop;

  -- 8 rota_covers(): covers by day and nothing else ------------------------------------------------
  foreach got in array array['rm', 'chef', 'two', 'sup', 'tm', 'whole', 'duty', 'gm', 'owner'] loop
    if pg_temp.ask(c ->> got, format('select string_agg(to_jsonb(x)::text, %L) from public.rota_covers(%L, %L, %L, %L) x', ';', org_a, loc, mon, mon + 6))
       is distinct from jsonb_build_object('day', mon, 'covers', 140)::text then
      fails := fails || format('rota_covers for %s', got);
    else passed := passed + 1; end if;
  end loop;
  got := pg_temp.ask(c ->> 'other', format('select count(*) from public.rota_covers(%L, %L, %L, %L)', org_a, loc, mon, mon + 6))
    || '|' || pg_temp.ask(c ->> 'rm', format('select count(*) from public.rota_covers(%L, %L, %L, %L)', org_a, loc2, mon, mon + 6))
    || '|' || pg_temp.ask(c ->> 'other', format('select count(*) from public.rota_covers(%L, %L, %L, %L)', org_b, loc, mon, mon + 6))
    || '|' || pg_temp.ask(c ->> 'rm', format('select count(*) from public.rota_covers(%L, %L, %L, %L)', org_a, loc, mon, mon + 63));
  if got <> 'ERR 42501|ERR 42501|0|ERR 22023' then fails := fails || format('rota_covers refusals (%s)', got); else passed := passed + 1; end if;

  -- 9 Labour report: no property budget or sales for one department, and it says so ---------------
  for r in select * from (values ('rm', 'false', false), ('chef', 'false', false), ('sup', 'false', false),
                                 ('whole', 'true', true), ('gm', 'true', true), ('owner', 'true', true)) v(who, flag, money)
  loop
    got := pg_temp.ask(c ->> r.who, format('select (x ->> %L) || %L || (x::text like %L or x::text like %L)::text from jsonb_array_elements(public.report_labour(%L, %L, %L, %L)) x where x ->> %L = %L',
      'property_totals', '/', '%420100%', '%150000%', org_a, mon, mon + 6, loc, 'location_id', loc));
    if got is distinct from r.flag || '/' || r.money::text then fails := fails || format('labour report for %s: %s', r.who, got); else passed := passed + 1; end if;
  end loop;
  if pg_temp.ask(c ->> 'rm', format('select 1 from public.labour_cost(%L, %L, %L, %L)', org_a, loc, mon, mon + 6)) <> 'ERR 42501'
     or pg_temp.ask(c ->> 'rm', format('select count(*) from public.payroll_export(%L, %L, %L)', org_a, mon, mon + 6)) <> 'ERR 42501' then
    fails := fails || 'pay figures reach the restaurant manager'::text;
  else passed := passed + 1; end if;

  -- 10 Comments ------------------------------------------------------------------------------------
  insert into public.rota_comments (organisation_id, location_id, day, membership_id, body, author_id) values
    (org_a, loc, mon, (m ->> utm::text)::uuid, 'About waiter', uo), (org_a, loc, mon, (m ->> uck::text)::uuid, 'About cook', uo),
    (org_a, loc, mon, null, 'Day', uo), (org_a, loc, mon, null, 'Day by restaurant', urm);
  for r in select * from (values
    ('rm', 'About waiter,Day by restaurant'), ('chef', 'About cook'), ('two', 'About cook,About waiter'), ('sup', ''), ('tm', ''), ('other', ''),
    ('whole', 'About cook,About waiter,Day,Day by restaurant'), ('duty', 'About cook,About waiter,Day,Day by restaurant'),
    ('owner', 'About cook,About waiter,Day,Day by restaurant')) v(who, want)
  loop
    got := pg_temp.ask(c ->> r.who, 'select string_agg(body, '','' order by body) from public.rota_comments');
    if got <> r.want then fails := fails || format('comments: %s sees [%s]', r.who, got); else passed := passed + 1; end if;
  end loop;
  got := '';
  for r in select * from (values ('rm', null::uuid), ('rm', utm), ('rm', uck), ('whole', uck)) v(who, about) loop
    got := got || left(pg_temp.ask(c ->> r.who, format('insert into public.rota_comments (organisation_id, location_id, day, membership_id, body) values (%L, %L, %L, %L, %L) returning 1', org_a, loc, mon + 1, m ->> r.about::text, 'New')), 9) || ';';
  end loop;
  if got <> '1;1;ERR 42501;1;' then fails := fails || format('adding comments (%s)', got); else passed := passed + 1; end if;

  -- 11 Tags ------------------------------------------------------------------------------------------
  insert into public.rota_tags (organisation_id, name) values (org_a, 'First aider') returning id into tag;
  insert into public.rota_tag_members (organisation_id, tag_id, membership_id)
  select org_a, tag, (m ->> x::text)::uuid from unnest(array[utm, uck, uno]) x;
  for r in select * from (values ('rm', array[utm, uno]), ('chef', array[uck, uno]), ('sup', '{}'::uuid[]), ('tm', '{}'), ('other', '{}'),
                                 ('whole', array[utm, uck, uno]), ('duty', array[utm, uck, uno]), ('owner', array[utm, uck, uno])) v(who, want)
  loop
    got := pg_temp.ask(c ->> r.who, 'select string_agg(membership_id::text, '','' order by membership_id::text) from public.rota_tag_members');
    if got <> coalesce((select string_agg(m ->> x::text, ',' order by m ->> x::text) from unnest(r.want) x), '') then
      fails := fails || format('tags seen by %s', r.who);
    else passed := passed + 1; end if;
  end loop;

  -- 12 Briefings: read -------------------------------------------------------------------------------
  insert into public.briefings (organisation_id, location_id, department_id, briefing_date, title, body, published_by) values
    (org_a, loc, rest, current_date, 'B rest', 'x', uo) returning id into b_rest;
  insert into public.briefings (organisation_id, location_id, department_id, briefing_date, title, body, published_by) values
    (org_a, loc, kit, current_date, 'B kit', 'x', uo) returning id into b_kit;
  insert into public.briefings (organisation_id, location_id, department_id, briefing_date, title, body, published_by) values
    (org_a, loc, null, current_date, 'B prop', 'x', uo) returning id into b_prop;
  insert into public.briefings (organisation_id, location_id, department_id, briefing_date, title, body, published_by) values
    (org_a, null, null, current_date, 'B all', 'x', uo) returning id into b_all;
  for r in select * from (values
    ('rm', 'B all,B prop,B rest'), ('sup', 'B all,B prop,B rest'), ('chef', 'B all,B kit,B prop'), ('tm', 'B all,B prop,B rest'),
    ('two', 'B all,B kit,B prop,B rest'), ('whole', 'B all,B kit,B prop,B rest'), ('duty', 'B all,B kit,B prop,B rest'),
    ('gm', 'B all,B kit,B prop,B rest'), ('owner', 'B all,B kit,B prop,B rest'), ('other', '')) v(who, want)
  loop
    got := pg_temp.ask(c ->> r.who, 'select string_agg(title, '','' order by title) from public.briefings');
    if got <> r.want then fails := fails || format('briefings: %s sees [%s]', r.who, got); else passed := passed + 1; end if;
  end loop;

  -- 13 Briefings: publish and archive (each: restaurant, kitchen, whole property, every property) ------
  for r in select * from (values
    ('rm', 'ynnn', 'ynnn'), ('sup', 'ynnn', 'ynnn'), ('chef', 'nynn', 'nynn'), ('two', 'yynn', 'yynn'), ('tm', 'nnnn', 'nnnn'), ('other', 'nnnn', 'nnnn'),
    ('whole', 'yyyn', 'yyyy'), ('duty', 'yyyn', 'yyyy'), ('gm', 'yyyn', 'yyyy'), ('owner', 'yyyy', 'yyyy')) v(who, pub, arc)
  loop
    got := '';
    for n in 1..4 loop
      got := got || case when pg_temp.ask(c ->> r.who, format('insert into public.briefings (organisation_id, location_id, department_id, briefing_date, title, body) values (%L, %L, %L, current_date, %L, %L) returning 1',
        org_a, case when n < 4 then loc end, case n when 1 then rest when 2 then kit end, 'Published', 'x')) = '1' then 'y' else 'n' end;
    end loop;
    if got <> r.pub then fails := fails || format('publishing briefings: %s %s, wanted %s', r.who, got, r.pub); else passed := passed + 1; end if;
    got := '';
    -- Fresh ones each time: an archived briefing cannot be brought back
    delete from public.briefings where organisation_id = org_a;
    insert into public.briefings (organisation_id, location_id, department_id, briefing_date, title, body, published_by) values
      (org_a, loc, rest, current_date, 'B rest', 'x', uo) returning id into b_rest;
    insert into public.briefings (organisation_id, location_id, department_id, briefing_date, title, body, published_by) values
      (org_a, loc, kit, current_date, 'B kit', 'x', uo) returning id into b_kit;
    insert into public.briefings (organisation_id, location_id, department_id, briefing_date, title, body, published_by) values
      (org_a, loc, null, current_date, 'B prop', 'x', uo) returning id into b_prop;
    insert into public.briefings (organisation_id, location_id, department_id, briefing_date, title, body, published_by) values
      (org_a, null, null, current_date, 'B all', 'x', uo) returning id into b_all;
    for n in 1..4 loop
      got := got || case when pg_temp.ask(c ->> r.who, format('with u as (update public.briefings set archived_at = now() where id = %L returning 1) select count(*) from u',
        (array[b_rest, b_kit, b_prop, b_all])[n])) = '1' then 'y' else 'n' end;
    end loop;
    if got <> r.arc then fails := fails || format('archiving briefings: %s %s, wanted %s', r.who, got, r.arc); else passed := passed + 1; end if;
  end loop;

  -- 14 New functions: definer with an empty search path, nothing for anon -------------------------------
  select count(*) into n from pg_proc p
  where p.oid in (to_regprocedure('public.rota_covers(uuid, uuid, date, date)'), to_regprocedure('public.rota_publication_versions(uuid, uuid, date)'),
                  to_regprocedure('private.rota_property_locations()'), to_regprocedure('private.rota_team_members()'),
                  to_regprocedure('public.rota_young_workers(uuid, date, date)'), to_regprocedure('public.rota_overridden_checks(uuid, uuid, date, date)'))
    and p.prosecdef and p.proconfig @> array['search_path=""'] and not has_function_privilege('anon', p.oid, 'execute');
  if n <> 6 then fails := fails || format('function grants or search path (%s of 6)', n); else passed := passed + 1; end if;

  if cardinality(fails) > 0 then
    raise exception 'DEPARTMENT ROTA PRIVACY TEST FAILED (% failed, % passed): %', cardinality(fails), passed, array_to_string(fails, ' · ');
  end if;
  raise exception 'DEPARTMENT ROTA PRIVACY TESTS PASSED (%/148)', passed;
end;
$t$;

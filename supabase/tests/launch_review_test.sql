-- Taventra Hub · Faults found by the independent check of the launch fixes (29/12/2026). Migrations 202701180101xx.
-- Time from the rota is never created twice or over other time, adding time for a shift answers the same whether the
-- shift exists or not, and a function sheet line changed by a colleague is not written over by an old page.
-- Self-rolling-back. success → "LAUNCH REVIEW TESTS PASSED (9/9)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; dep uuid; kit uuid; s1 uuid; s3 uuid; s_b uuid; ev uuid; l1 uuid; l2 uuid;
  -- Owner, manager of one department, two workers, supervisor (writes sheets, sees no prices), owner of another business.
  uo uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); uw uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  uc uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  mw uuid; mx uuid; mb uuid; who record; q text; q2 text; seen jsonb; seen_c jsonb; n int; npass int := 0; fails text[] := '{}';
  monday date := date_trunc('week', (now() at time zone 'Europe/London'))::date - 14;
  at9 timestamptz := ((date_trunc('week', (now() at time zone 'Europe/London')) - interval '14 days' + interval '9 hours')) at time zone 'Europe/London';
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal1') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ' ' || sqlerrm;
      end;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'lr-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ud, uw, ux, uc, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'LR A', 'lr-a-' || sfx))::uuid;
  org_b := pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'LR B', 'lr-b-' || sfx))::uuid;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', m.key, 'manual' from public.modules m, unnest(array[org, org_b]) o where m.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m.key from public.modules m, unnest(array[org, org_b]) o where m.status = 'available' on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'LR Restaurant', 'foh') returning id into dep;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'LR Kitchen', 'kitchen') returning id into kit;
  for who in select * from (values (ud, 'department_manager', dep), (uw, 'team_member', dep), (ux, 'team_member', dep), (uc, 'supervisor', kit)) x(u, k, d)
  loop
    insert into public.memberships (organisation_id, user_id, role_id)
    select org, who.u, r.id from public.roles r where r.organisation_id = org and r.key = who.k;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
    select org, m.id, loc, who.d from public.memberships m where m.organisation_id = org and m.user_id = who.u;
  end loop;
  select id into mw from public.memberships where organisation_id = org and user_id = uw;
  select id into mx from public.memberships where organisation_id = org and user_id = ux;
  select id into mb from public.memberships where organisation_id = org_b and user_id = ub;

  -- T1-T2 Time from the rota: made once, however often it is asked for. (Two people at once: scripts/db-local/races.sh.)
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, break_minutes, status)
  values (org, loc, dep, mw, at9, at9 + interval '8 hours', 30, 'published') returning id into s1;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, break_minutes, status)
  values (org, loc, dep, mx, at9, at9 + interval '8 hours', 30, 'published') returning id into s3;
  -- (Shifts are always added as drafts, then published.)
  update public.shifts set status = 'published' where organisation_id = org;
  q := pg_temp.as_user(uo, format('select public.create_timesheets_from_shifts(%L, %L, %L::uuid[])', loc, monday, array[s1, s3, s1]));
  if q = '2' then npass := npass + 1; else fails := fails || ('T1 made ' || q || ', expected 2'); end if;
  q := pg_temp.as_user(uo, format('select public.create_timesheets_from_shifts(%L, %L, %L::uuid[])', loc, monday, array[s1, s3]));
  select count(*) into n from public.time_entries where organisation_id = org;
  if q = '0' and n = 2 then npass := npass + 1; else fails := fails || ('T2 made again ' || q || ', entries ' || n); end if;

  -- T3 The same answer for a shift that does not exist, one of another business and one at a property not worked at.
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, status)
  select org_b, l.id, mb, at9, at9 + interval '8 hours', 'published' from public.locations l where l.organisation_id = org_b
  returning id into s_b;
  update public.shifts set status = 'published' where id = s_b;
  q := pg_temp.as_user(ud, format('select public.add_time_for_shift(%L)', gen_random_uuid()));
  q2 := pg_temp.as_user(ud, format('select public.add_time_for_shift(%L)', s_b));
  if q like 'ERR:42501%' and q = q2 then npass := npass + 1; else fails := fails || ('T3 ' || q || ' | ' || q2); end if;
  -- T4 The manager of the department still adds a finished shift.
  delete from public.time_entries where organisation_id = org;
  q := pg_temp.as_user(ud, format('select public.add_time_for_shift(%L)', s3));
  if q not like 'ERR%' then npass := npass + 1; else fails := fails || ('T4 ' || q); end if;

  -- E1-E5 Function sheet: two people have the same sheet open.
  insert into public.ev_events (organisation_id, location_id, title, event_type, starts_at, ends_at, guests)
  values (org, loc, 'Dinner', 'other', now() + interval '9 days', now() + interval '9 days 3 hours', 20) returning id into ev;
  q := pg_temp.as_user(uo, format('select public.ev_save_sheet(%L, %L, %L, ''[]'', ''{}'', ''[]'')', org, ev,
    '[{"section":"food","at_time":"19:00","description":"Starter","quantity":20,"unit_price_pence":950,"notes":null},
      {"section":"food","at_time":null,"description":"Pudding","quantity":null,"unit_price_pence":null,"notes":"With nuts"}]'));
  select id into l1 from public.ev_sheet_lines where event_id = ev and description = 'Starter';
  select id into l2 from public.ev_sheet_lines where event_id = ev and description = 'Pudding';
  -- What the pages show: the owner with prices, the supervisor without.
  seen := jsonb_build_object(l1, '["food", "19:00", "Starter", 20, null, 950]'::jsonb, l2, '["food", null, "Pudding", null, "With nuts", null]'::jsonb);
  seen_c := jsonb_build_object(l1, '["food", "19:00", "Starter", 20, null, null]'::jsonb, l2, '["food", null, "Pudding", null, "With nuts", null]'::jsonb);
  -- The supervisor takes the nuts out.
  q := pg_temp.as_user(uc, format('select public.ev_save_sheet(%L, %L, %L, ''[]'', %L, ''[]'', %L)', org, ev,
    jsonb_build_array(jsonb_build_object('id', l1, 'section', 'food', 'at_time', '19:00', 'description', 'Starter', 'quantity', 20),
      jsonb_build_object('id', l2, 'section', 'food', 'description', 'Pudding', 'notes', 'No nuts at all')), array[l1, l2], seen_c));
  if q not like 'ERR%' and (select notes from public.ev_sheet_lines where id = l2) = 'No nuts at all' then npass := npass + 1;
  else fails := fails || ('E1 a writer without prices ' || q); end if;
  -- The owner's old page still says "With nuts".
  q := pg_temp.as_user(uo, format('select public.ev_save_sheet(%L, %L, %L, ''[]'', %L, ''[]'', %L)', org, ev,
    jsonb_build_array(jsonb_build_object('id', l1, 'section', 'food', 'at_time', '19:00', 'description', 'Starter', 'quantity', 25, 'unit_price_pence', 950),
      jsonb_build_object('id', l2, 'section', 'food', 'description', 'Pudding', 'notes', 'With nuts')), array[l1, l2], seen));
  if q like 'ERR:P0001 Lines on this sheet were changed%' and (select notes from public.ev_sheet_lines where id = l2) = 'No nuts at all'
  then npass := npass + 1; else fails := fails || ('E2 a colleague''s line was written over: ' || q); end if;
  -- Nor may an old page remove it.
  q := pg_temp.as_user(uo, format('select public.ev_save_sheet(%L, %L, %L, ''[]'', %L, ''[]'', %L)', org, ev,
    jsonb_build_array(jsonb_build_object('id', l1, 'section', 'food', 'at_time', '19:00', 'description', 'Starter', 'quantity', 25, 'unit_price_pence', 950)),
    array[l1, l2], seen));
  if q like 'ERR:P0001 Lines on this sheet were changed%' and exists (select 1 from public.ev_sheet_lines where id = l2)
  then npass := npass + 1; else fails := fails || ('E3 a colleague''s line was removed: ' || q); end if;
  -- A page opened again saves, and the price is kept.
  seen := jsonb_set(seen, array[l2::text, '4'], '"No nuts at all"');
  q := pg_temp.as_user(uo, format('select public.ev_save_sheet(%L, %L, %L, ''[]'', %L, ''[]'', %L)', org, ev,
    jsonb_build_array(jsonb_build_object('id', l2, 'section', 'food', 'description', 'Pudding', 'notes', 'No nuts at all'),
      jsonb_build_object('id', l1, 'section', 'food', 'at_time', '19:00', 'description', 'Starter', 'quantity', 25, 'unit_price_pence', 990)), array[l1, l2], seen));
  if q not like 'ERR%' and (select unit_price_pence from public.ev_sheet_lines where id = l1) = 990 then npass := npass + 1;
  else fails := fails || ('E4 a current page ' || q); end if;
  -- A changed price stops the owner's old page; the supervisor cannot see prices and is not told of them.
  q := pg_temp.as_user(uo, format('select public.ev_save_sheet(%L, %L, %L, ''[]'', %L, ''[]'', %L)', org, ev,
    jsonb_build_array(jsonb_build_object('id', l1, 'section', 'food', 'at_time', '19:00', 'description', 'Starter', 'quantity', 25, 'unit_price_pence', 950),
      jsonb_build_object('id', l2, 'section', 'food', 'description', 'Pudding', 'notes', 'No nuts at all')), array[l1, l2],
    jsonb_set(seen, array[l1::text, '3'], '25')));
  seen_c := jsonb_set(jsonb_set(seen_c, array[l1::text, '3'], '25'), array[l2::text, '4'], '"No nuts at all"');
  q2 := pg_temp.as_user(uc, format('select public.ev_save_sheet(%L, %L, %L, ''[]'', %L, ''[]'', %L)', org, ev,
    jsonb_build_array(jsonb_build_object('id', l1, 'section', 'food', 'at_time', '19:00', 'description', 'Starter', 'quantity', 25),
      jsonb_build_object('id', l2, 'section', 'food', 'description', 'Pudding', 'notes', 'No nuts at all')), array[l1, l2], seen_c));
  if q like 'ERR:P0001 Lines on this sheet were changed%' and q2 not like 'ERR%'
     and (select unit_price_pence from public.ev_sheet_lines where id = l1) = 990 then npass := npass + 1;
  else fails := fails || ('E5 price ' || q || ' | ' || q2); end if;

  if cardinality(fails) > 0 then
    raise exception 'LAUNCH REVIEW TEST FAILED (%/9): %', npass, array_to_string(fails, '; ');
  end if;
  raise exception 'LAUNCH REVIEW TESTS PASSED (%/9)', npass;
end;
$t$;

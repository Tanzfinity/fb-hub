-- Taventra Hub · Time work for department managers (29/12/2026): the six time functions act on and show
-- only the caller's departments, people who cover the whole property see all of it, and clocking set-up
-- stays with them. Migration 20270115200010.
-- Shifts are inserted as drafts (a trigger), then published. Every check runs; the message lists all
-- that fail. Nothing depends on the time of day.
-- Self-rolling-back. success → "TIME DEPARTMENTS TESTS PASSED (18/18)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; v text; npass int := 0; fails text[] := '{}';
  -- Owner; General Manager, restaurant and bar managers; manager of two departments; waiter, barman,
  -- a person in both, someone at the inn; the inn's manager; owner of another business.
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ur uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  u2 uuid := gen_random_uuid(); uw uuid := gen_random_uuid(); uq uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  ui uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  mw uuid; mq uuid; mx uuid; mi uuid; mg uuid; mr uuid; who record;
  d_r uuid; d_b uuid; d_i uuid; s_w uuid; s_q uuid; s_xr uuid; s_xb uuid; s_g uuid; s_i uuid; s_w2 uuid; s_x0 uuid;
  mon date := date_trunc('week', (now() at time zone 'Europe/London')::date)::date - 14;
  p text; q text;
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate;
      end;
    end $b$ $f$;
  execute $f$
    create function pg_temp.try_as(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      begin
        r := pg_temp.as_user(p_uid, p_sql);
        if r like 'ERR%' then return r; end if;
        raise exception 'undo' using errcode = 'UU001';
      exception when sqlstate 'UU001' then return 'ok';
      end;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'td-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ur, ub, u2, uw, uq, ux, ui, um, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'TD A', 'td-a-' || sfx))::uuid;
  org_b := pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'TD B', 'td-b-' || sfx))::uuid;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, key from public.modules, unnest(array[org, org_b]) o where status = 'available' on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'TD Restaurant', 'foh') returning id into d_r;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'TD Bar', 'bar') returning id into d_b;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc2, 'TD Inn restaurant', 'foh') returning id into d_i;
  for who in select * from (values
      (ug, 'general_manager', loc, null::uuid), (ur, 'department_manager', loc, d_r), (ub, 'department_manager', loc, d_b),
      (u2, 'department_manager', loc, d_r), (u2, 'department_manager', loc, d_b), (um, 'department_manager', loc2, d_i),
      (uw, 'team_member', loc, d_r), (uq, 'team_member', loc, d_b), (ux, 'team_member', loc, d_r), (ux, 'team_member', loc, d_b),
      (ui, 'team_member', loc2, d_i)) x(u, k, l, d)
  loop
    insert into public.memberships (organisation_id, user_id, role_id)
    select org, who.u, r.id from public.roles r where r.organisation_id = org and r.key = who.k on conflict do nothing;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
    select org, m.id, who.l, who.d from public.memberships m where m.organisation_id = org and m.user_id = who.u;
  end loop;
  select id into mw from public.memberships where organisation_id = org and user_id = uw;
  select id into mq from public.memberships where organisation_id = org and user_id = uq;
  select id into mx from public.memberships where organisation_id = org and user_id = ux;
  select id into mi from public.memberships where organisation_id = org and user_id = ui;
  select id into mg from public.memberships where organisation_id = org and user_id = ug;
  select id into mr from public.memberships where organisation_id = org and user_id = ur;

  -- One finished shift each on different days; the person in both departments has one in each, and one
  -- with no department.
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org, loc, d_r, mw, mon + time '09:00', mon + time '15:00') returning id into s_w;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org, loc, d_r, mw, mon + 3 + time '09:00', mon + 3 + time '15:00') returning id into s_w2;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org, loc, d_b, mq, mon + time '09:00', mon + time '15:00') returning id into s_q;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org, loc, d_r, mx, mon + time '09:00', mon + time '15:00') returning id into s_xr;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org, loc, d_b, mx, mon + 1 + time '09:00', mon + 1 + time '15:00') returning id into s_xb;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org, loc, null, mx, mon + 2 + time '09:00', mon + 2 + time '15:00') returning id into s_x0;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org, loc, null, mg, mon + time '09:00', mon + time '15:00') returning id into s_g;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org, loc2, d_i, mi, mon + time '09:00', mon + time '15:00') returning id into s_i;
  update public.shifts set status = 'published' where organisation_id = org;

  -- D1-D4 Add missing time: own people yes; another department, the General Manager, another property no.
  p := 'select public.add_time_entry(%L, %L, %L, %L, 0, ''Forgot'')';
  q := pg_temp.try_as(ur, format(p, mw, loc, mon + 4 + time '09:00', mon + 4 + time '12:00'));
  if q = 'ok' then npass := npass + 1; else fails := fails || ('D1 own person ' || q); end if;
  v := '';
  for who in select * from (values (mq, loc), (mg, loc), (mi, loc2), (mi, loc)) x(m, l) loop
    q := pg_temp.try_as(ur, format(p, who.m, who.l, mon + 4 + time '09:00', mon + 4 + time '12:00'));
    if q = 'ok' then v := v || ' ' || who.m; end if;
  end loop;
  if v = '' then npass := npass + 1; else fails := fails || ('D2 added for someone else''s person' || v); end if;
  q := pg_temp.try_as(ug, format(p, mq, loc, mon + 4 + time '09:00', mon + 4 + time '12:00'))
    || pg_temp.try_as(uo, format(p, mi, loc2, mon + 4 + time '09:00', mon + 4 + time '12:00'));
  if q = 'okok' then npass := npass + 1; else fails := fails || ('D3 whole-property people ' || q); end if;
  q := pg_temp.try_as(uw, format(p, mw, loc, mon + 4 + time '09:00', mon + 4 + time '12:00')) || ' '
    || pg_temp.try_as(uz, format(p, mw, loc, mon + 4 + time '09:00', mon + 4 + time '12:00'));
  if q = 'ERR:42501 ERR:42501' then npass := npass + 1; else fails := fails || ('D4 staff or another business ' || q); end if;

  -- D5-D8 "They worked it": the shift's department counts, not only the person's.
  p := 'select public.add_time_for_shift(%L)';
  q := pg_temp.try_as(ur, format(p, s_w)) || pg_temp.try_as(ur, format(p, s_xr)) || pg_temp.try_as(ur, format(p, s_x0));
  if q = 'okokok' then npass := npass + 1; else fails := fails || ('D5 own shifts ' || q); end if;
  q := pg_temp.try_as(ur, format(p, s_q)) || pg_temp.try_as(ur, format(p, s_xb)) || pg_temp.try_as(ur, format(p, s_g));
  if q = 'ERR:P0001ERR:P0001ERR:P0001' then npass := npass + 1; else fails := fails || ('D6 other shifts ' || q); end if;
  q := pg_temp.try_as(ur, format(p, s_i)) || pg_temp.try_as(ug, format(p, s_i)) || pg_temp.try_as(uz, format(p, s_w));
  if q = 'ERR:42501ERR:42501ERR:42501' then npass := npass + 1; else fails := fails || ('D7 other property or business ' || q); end if;
  q := pg_temp.try_as(ug, format(p, s_q)) || pg_temp.try_as(ug, format(p, s_xb)) || pg_temp.try_as(u2, format(p, s_xb));
  if q = 'okokok' then npass := npass + 1; else fails := fails || ('D8 whole property, or both departments ' || q); end if;

  -- D9-D11 Timesheets from the rota.
  p := 'select string_agg(c.shift_id::text, '','' order by c.shift_id::text) from public.rota_timesheet_candidates(%L, %L) c';
  q := pg_temp.as_user(ur, format(p, loc, mon));
  select string_agg(x, ',' order by x) into v from unnest(array[s_w, s_w2, s_xr, s_x0]::text[]) x;
  if q = v then npass := npass + 1; else fails := fails || ('D9 candidates ' || q); end if;
  q := pg_temp.as_user(ug, format(p, loc, mon));
  select string_agg(x, ',' order by x) into v from unnest(array[s_w, s_w2, s_q, s_xr, s_xb, s_x0, s_g]::text[]) x;
  if q = v then npass := npass + 1; else fails := fails || ('D10 whole property ' || q); end if;
  q := pg_temp.as_user(ub, format('select public.create_timesheets_from_shifts(%L, %L, %L::uuid[])', loc, mon, array[s_w, s_q, s_xr, s_xb, s_i]));
  if q = '2' and (select count(*) from public.time_entries where shift_id in (s_q, s_xb)) = 2
     and not exists (select 1 from public.time_entries where shift_id in (s_w, s_xr, s_i)) then npass := npass + 1;
  else fails := fails || ('D11 created ' || q); end if;

  -- D12-D16 The reports' totals. The person in both departments has worked one bar and one restaurant shift.
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at, method, status)
  values (org, loc, mx, s_xr, mon + time '09:20', mon + time '15:00', 'manager', 'completed'),
         (org, loc, mw, s_w, mon + time '09:00', mon + time '15:00', 'manager', 'completed'),
         (org, loc, mw, null, mon + 5 + time '09:00', mon + 5 + time '11:00', 'manager', 'completed');
  p := 'select string_agg(a.membership_id || '':'' || a.shifts || '':'' || a.late_count || '':'' || a.no_shows, '','' order by a.membership_id::text) from public.attendance_summary(%L, %L, %L) a';
  q := pg_temp.as_user(ur, format(p, loc, mon, mon + 6));
  select string_agg(x, ',' order by x) into v from unnest(array[mw || ':2:0:1', mx || ':2:1:1']) x;
  if q = v then npass := npass + 1; else fails := fails || ('D12 attendance, restaurant ' || q); end if;
  q := pg_temp.as_user(ub, format(p, loc, mon, mon + 6));
  select string_agg(x, ',' order by x) into v from unnest(array[mq || ':1:0:0', mx || ':2:0:1']) x;
  if q = v then npass := npass + 1; else fails := fails || ('D13 attendance, bar ' || q); end if;
  q := pg_temp.as_user(ug, format(p, loc, mon, mon + 6));
  select string_agg(x, ',' order by x) into v from unnest(array[mw || ':2:0:1', mq || ':1:0:0', mx || ':3:1:1', mg || ':1:0:1']) x;
  if q = v then npass := npass + 1; else fails := fails || ('D14 attendance, whole property ' || q); end if;
  p := 'select string_agg(a.membership_id || '':'' || a.worked_minutes, '','' order by a.membership_id::text) from public.overtime_summary(%L, %L, %L) a';
  q := pg_temp.as_user(ur, format(p, loc, mon, mon + 6)) || '|' || pg_temp.as_user(ug, format(p, loc, mon, mon + 6));
  select string_agg(x, ',' order by x) into v from unnest(array[mw || ':480', mx || ':340']) x;
  select v || '|' || string_agg(x, ',' order by x) into v from unnest(array[mw || ':480', mx || ':700', mq || ':360']) x;
  if q = v then npass := npass + 1; else fails := fails || ('D15 overtime ' || q); end if;
  v := '';
  foreach p in array array['select count(*) from public.attendance_summary(%L, %L, %L)', 'select count(*) from public.overtime_summary(%L, %L, %L)'] loop
    v := v || pg_temp.as_user(ur, format(p, loc2, mon, mon + 6)) || pg_temp.as_user(um, format(p, loc, mon, mon + 6))
           || pg_temp.as_user(uz, format(p, loc, mon, mon + 6)) || pg_temp.as_user(uw, format(p, loc, mon, mon + 6));
  end loop;
  if v = repeat('ERR:42501', 8) then npass := npass + 1; else fails := fails || ('D16 other property, business or staff ' || v); end if;

  -- D17 Setting up clocking stays with people who cover the whole property.
  q := pg_temp.try_as(ur, format('select public.rotate_clock_qr(%L)', loc)) || pg_temp.try_as(u2, format('select public.create_kiosk_link(%L)', loc))
    || pg_temp.try_as(ug, format('select public.rotate_clock_qr(%L)', loc));
  if q = 'ERR:42501ERR:42501ok' then npass := npass + 1; else fails := fails || ('D17 set-up ' || q); end if;
  -- D18 The helpers are not for clients.
  if not exists (select 1 from pg_proc f join pg_namespace n on n.oid = f.pronamespace
                 where n.nspname = 'private' and f.proname in ('require_time_worker', 'time_departments', 'time_in_scope')
                   and (has_function_privilege('authenticated', f.oid, 'execute') or has_function_privilege('anon', f.oid, 'execute')))
     and (select count(*) from pg_proc where proname in ('require_time_worker', 'time_departments', 'time_in_scope')) = 3
  then npass := npass + 1; else fails := fails || 'D18 helpers can be called by clients'::text; end if;

  if cardinality(fails) > 0 then
    raise exception 'TIME DEPARTMENTS TESTS FAILED: % passed; %', npass, array_to_string(fails, ' | ');
  end if;
  raise exception 'TIME DEPARTMENTS TESTS PASSED (%/18)', npass;
end $t$;

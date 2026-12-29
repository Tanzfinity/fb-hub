-- Taventra Hub · Timesheets that need putting right (29/12/2026). Migrations 20270115200050 to
-- 20270115200070 and 20270115200110: a forgotten clock-out does not stop the next clock-in, corrections
-- cannot overlap other time, payroll checks name old overlaps, and an approval can be taken back.
-- Every check runs; the message lists all that fail. Times are counted back from now, so nothing
-- depends on the time of day.
-- Self-rolling-back. success → "TIME CORRECTIONS TESTS PASSED (31/31)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; dep uuid; code text; kiosk text; pin text; v text; q text; npass int := 0; fails text[] := '{}';
  -- Owner, time manager (no pay access), worker by QR code, worker by tablet, HR & Payroll limited to
  -- the inn, owner of another business, another worker.
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uw uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  up uuid := gen_random_uuid(); uz uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  mo uuid; mw uuid; mk uuid; mx uuid; who record; e1 uuid; e2 uuid; e3 uuid; e4 uuid; e5 uuid; r_pay uuid;
  t0 timestamptz := date_trunc('minute', now()) - interval '10 days'; n int; te public.time_entries;
  -- The clocks going back: 25/10/2026, 02:00 to 01:00.
  c timestamptz := '2026-10-24 21:00+00';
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
        -- A new request starts without the flag that the clocking functions set.
        perform set_config('fbhub.clocking', '', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        perform set_config('fbhub.clocking', '', true);
        return 'ERR:' || sqlstate || ' ' || sqlerrm;
      end;
    end $b$ $f$;
  execute $f$
    create function pg_temp.fix(p_uid uuid, p_entry uuid, p_in timestamptz, p_out timestamptz, p_break int default null)
    returns text language plpgsql as $b$
    begin
      return pg_temp.as_user(p_uid, format(
        'update public.time_entries set clock_in_at = %L, clock_out_at = %L, break_minutes_override = %L where id = %L returning status',
        p_in, p_out, p_break, p_entry));
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'tc-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uw, uk, up, uz, ux]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'TC A', 'tc-a-' || sfx))::uuid;
  perform pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'TC B', 'tc-b-' || sfx));
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o.id, 'module', m.key, 'manual' from public.modules m, public.organisations o
  where m.status = 'available' and o.slug in ('tc-a-' || sfx, 'tc-b-' || sfx);
  insert into public.organisation_modules (organisation_id, module_key)
  select o.id, m.key from public.modules m, public.organisations o
  where m.status = 'available' and o.slug in ('tc-a-' || sfx, 'tc-b-' || sfx) on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'TC Restaurant', 'foh') returning id into dep;
  -- HR & Payroll without every property.
  insert into public.roles (organisation_id, key, name) values (org, 'tc_pay', 'TC pay, some properties') returning id into r_pay;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, r_pay, 'pay.manage'), (org, r_pay, 'people.view');
  for who in select * from (values (um, 'manager', loc), (uw, 'team_member', loc), (uk, 'team_member', loc2),
                                   (up, 'tc_pay', loc2), (ux, 'team_member', loc)) x(u, k, l)
  loop
    insert into public.memberships (organisation_id, user_id, role_id)
    select org, who.u, r.id from public.roles r where r.organisation_id = org and r.key = who.k;
    insert into public.employee_assignments (organisation_id, membership_id, location_id)
    select org, m.id, who.l from public.memberships m where m.organisation_id = org and m.user_id = who.u;
  end loop;
  select id into mo from public.memberships where organisation_id = org and user_id = uo;
  select id into mw from public.memberships where organisation_id = org and user_id = uw;
  select id into mk from public.memberships where organisation_id = org and user_id = uk;
  select id into mx from public.memberships where organisation_id = org and user_id = ux;
  insert into public.clock_settings (location_id, organisation_id, method) values (loc, org, 'qr'), (loc2, org, 'kiosk');
  select qr_token into code from public.clock_settings where location_id = loc;
  kiosk := pg_temp.as_user(uo, format('select public.create_kiosk_link(%L)', loc2));
  pin := pg_temp.as_user(uk, format('select public.my_clock_pin(%L)', org));

  -- F1-F9 A clock-out forgotten more than 24 hours ago.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, method)
  values (org, loc, mw, now() - interval '30 hours', 'qr') returning id into e1;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, method)
  values (org, loc2, mk, now() - interval '30 hours', 'kiosk') returning id into e2;
  q := pg_temp.as_user(uw, format('select public.clock_status(%L, %L)', org, loc));
  if q like '%"state": "out"%' and q like '%"missed"%' then npass := npass + 1; else fails := fails || ('F1 status ' || q); end if;
  q := pg_temp.as_user(uw, format('select public.clock_action(%L, %L, ''out'', %L, null, null, null)', org, loc, code));
  if q like 'ERR:P0001%more than 24 hours%' then npass := npass + 1; else fails := fails || ('F2 clock out ' || q); end if;
  q := pg_temp.as_user(uw, format('select public.clock_action(%L, %L, ''in'', %L, null, null, null)', org, loc, code));
  if q not like 'ERR%' then npass := npass + 1; else fails := fails || ('F3 clock in again (phone) ' || q); end if;
  q := pg_temp.as_user(uw, format('select public.kiosk_clock(%L, %L, ''in'', null, null, null, null)', kiosk, pin));
  if q not like 'ERR%' then npass := npass + 1; else fails := fails || ('F4 clock in again (tablet) ' || q); end if;
  select count(*) into n from public.time_entries where id in (e1, e2) and no_clock_out and status = 'open' and clock_out_at is null;
  if n = 2 then npass := npass + 1; else fails := fails || ('F5 old entries kept without a finish time: ' || n); end if;
  select count(*) into n from public.notifications
  where organisation_id = org and kind = 'time.no_clock_out' and recipient_id = um and link like '%/rota/timesheets?week=%';
  if n = 1 then npass := npass + 1; else fails := fails || ('F6 manager told ' || n); end if;
  q := pg_temp.as_user(uw, format('select public.clock_action(%L, %L, ''in'', %L, null, null, null)', org, loc, code));
  if q like 'ERR:P0001 You are already clocked in%' then npass := npass + 1; else fails := fails || ('F7 twice today ' || q); end if;
  -- Payroll still stops on it, and pays nothing for it.
  q := pg_temp.as_user(uo, format('select string_agg(c.severity || c.check_key, '','') from public.payroll_checks(%L, current_date - 3, current_date + 1) c where c.membership_id = %L', org, mw), 'aal2')
    || pg_temp.as_user(uo, format('select sum(x.paid_minutes) from public.payroll_export(%L, current_date - 3, current_date + 1, null) x where x.membership_id = %L', org, mw), 'aal2');
  if q like '%block%' and q ~ '[a-z_](0)?$' then npass := npass + 1; else fails := fails || ('F8 payroll ' || q); end if;
  -- The manager adds the finish time; the mark stays.
  q := pg_temp.fix(um, e1, now() - interval '30 hours', now() - interval '23 hours', 30);
  select * into te from public.time_entries where id = e1;
  if q = 'completed' and te.no_clock_out then npass := npass + 1; else fails := fails || ('F9 finish time added ' || q); end if;
  -- F10 Someone who came in less than 24 hours ago clocks out as before (night shifts).
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, method)
  values (org, loc, mx, now() - interval '20 hours', 'qr') returning id into e3;
  q := pg_temp.as_user(ux, format('select public.clock_action(%L, %L, ''in'', %L, null, null, null)', org, loc, code)) || '|'
    || pg_temp.as_user(ux, format('select public.clock_action(%L, %L, ''out'', %L, null, null, null)', org, loc, code));
  if q like 'ERR:P0001 You are already clocked in.|%' and split_part(q, '|', 2) not like 'ERR%' then npass := npass + 1;
  else fails := fails || ('F10 under 24 hours ' || q); end if;

  -- C1-C10 Corrections. The worker has 09:00-12:00 and 13:00-17:00 (counted from t0).
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org, loc, mw, t0, t0 + interval '3 hours', 'qr', 'completed', 0) returning id into e3;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org, loc, mw, t0 + interval '4 hours', t0 + interval '8 hours', 'qr', 'completed', 0) returning id into e4;
  q := pg_temp.fix(um, e3, t0, t0 + interval '8 hours', 0);
  if q like 'ERR:P0001 This overlaps%' then npass := npass + 1; else fails := fails || ('C1 overlap ' || q); end if;
  q := pg_temp.fix(um, e3, t0 - interval '30 minutes', t0 + interval '4 hours', 0);
  if q = 'completed' then npass := npass + 1; else fails := fails || ('C2 up to the next start ' || q); end if;
  q := pg_temp.fix(um, e4, t0 + interval '4 hours', now() + interval '1 hour', 0);
  if q like 'ERR:P0001%24 hours%' then npass := npass + 1; else fails := fails || ('C3 over 24 hours ' || q); end if;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status)
  values (org, loc, mx, now() - interval '15 hours' - interval '10 days', now() - interval '10 hours' - interval '10 days', 'qr', 'completed') returning id into e5;
  q := pg_temp.fix(um, e5, now() - interval '15 minutes', now() + interval '2 hours', 0);
  if q like 'ERR:P0001%future%' then npass := npass + 1; else fails := fails || ('C4 future ' || q); end if;
  q := pg_temp.fix(um, e4, t0 + interval '4 hours', t0 + interval '8 hours', 240) || '|'
    || pg_temp.fix(um, e4, t0 + interval '4 hours', t0 + interval '8 hours', 239);
  if q like 'ERR:P0001 The break must be shorter%|completed' then npass := npass + 1; else fails := fails || ('C5 break ' || q); end if;
  q := pg_temp.as_user(um, format('select public.add_time_entry(%L, %L, %L, %L, 60, ''Forgot'')', mw, loc, t0 + interval '10 hours', t0 + interval '11 hours'));
  if q like 'ERR:P0001 The break must be shorter%' then npass := npass + 1; else fails := fails || ('C6 added break ' || q); end if;
  -- Seconds do not make an overlap: the forms have none.
  update public.time_entries set clock_in_at = t0 + interval '4 hours 40 seconds', break_minutes_override = 200 where id = e4;
  q := pg_temp.fix(um, e3, t0, t0 + interval '4 hours 50 seconds', 0);
  if q = 'completed' then npass := npass + 1; else fails := fails || ('C7 seconds ' || q); end if;
  -- A night shift, and one through the hour that the clocks go back.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org, loc, mx, c, c + interval '3 hours 30 minutes', 'qr', 'completed', 0) returning id into e5;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org, loc, mx, c + interval '4 hours 30 minutes', c + interval '9 hours', 'qr', 'completed', 0);
  q := pg_temp.fix(um, e5, c, c + interval '4 hours 30 minutes', 0) || '|' || pg_temp.fix(um, e5, c, c + interval '4 hours 31 minutes', 0);
  if q like 'completed|ERR:P0001 This overlaps%' then npass := npass + 1; else fails := fails || ('C8 clock change ' || q); end if;
  -- A break that was never ended must be typed in.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, method, no_clock_out)
  values (org, loc, mx, t0 - interval '5 days', 'qr', true) returning id into e5;
  insert into public.time_breaks (organisation_id, entry_id, started_at) values (org, e5, t0 - interval '5 days' + interval '2 hours');
  q := pg_temp.fix(um, e5, t0 - interval '5 days', t0 - interval '5 days' + interval '6 hours') || '|'
    || pg_temp.fix(um, e5, t0 - interval '5 days', t0 - interval '5 days' + interval '6 hours', 20);
  if q like 'ERR:P0001 They did not end their break%|completed' then npass := npass + 1; else fails := fails || ('C9 open break ' || q); end if;
  -- A note or an approval does not need the times to be right: rows from before keep working.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org, loc, mw, t0 + interval '7 hours', t0 + interval '9 hours', 'qr', 'completed', 0) returning id into e5;
  q := pg_temp.as_user(um, format('update public.time_entries set manager_note = ''Seen'' where id = %L returning status', e5)) || '|'
    || pg_temp.as_user(um, format('update public.time_entries set status = ''approved'' where id in (%L, %L) returning status', e5, e4));
  if q = 'completed|approved' then npass := npass + 1; else fails := fails || ('C10 old rows ' || q); end if;
  -- C11 The payroll checks name the pair once, with the minutes, and not as something that blocks.
  q := pg_temp.as_user(uo, format('select string_agg(c.severity || '':'' || c.detail, '','') from public.payroll_checks(%L, (%L::timestamptz at time zone ''Europe/London'')::date - 1, (%L::timestamptz at time zone ''Europe/London'')::date + 1) c where c.check_key = ''overlap''', org, t0, t0), 'aal2');
  if q = 'warn:60' then npass := npass + 1; else fails := fails || ('C11 overlap warning ' || q); end if;

  -- R1-R10 Taking an approval back (e4: 4 hours 40 seconds to 8 hours, break 200, approved by the manager).
  q := pg_temp.as_user(um, format('select public.reopen_timesheet_entry(%L, ''Wrong break'')', e4), 'aal2')
    || pg_temp.as_user(uw, format('select public.reopen_timesheet_entry(%L, ''Wrong break'')', e4), 'aal2')
    || pg_temp.as_user(uo, format('select public.reopen_timesheet_entry(%L, ''Wrong break'')', e4), 'aal1')
    || pg_temp.as_user(uz, format('select public.reopen_timesheet_entry(%L, ''Wrong break'')', e4), 'aal2')
    || pg_temp.as_user(up, format('select public.reopen_timesheet_entry(%L, ''Wrong break'')', e4), 'aal2');
  if (select count(*) from regexp_matches(q, 'ERR:42501', 'g')) = 5 then npass := npass + 1; else fails := fails || ('R1 who may ' || q); end if;
  q := pg_temp.as_user(uo, format('select public.reopen_timesheet_entry(%L, '' x '')', e4), 'aal2');
  if q like 'ERR:P0001 Say why%' then npass := npass + 1; else fails := fails || ('R2 reason ' || q); end if;
  q := pg_temp.fix(uo, e4, t0 + interval '4 hours', t0 + interval '8 hours', 30);
  if q like 'ERR:P0001%approved and cannot be changed%' then npass := npass + 1; else fails := fails || ('R3 still locked ' || q); end if;
  perform pg_temp.as_user(uo, format('select public.log_export(%L, ''payroll'', jsonb_build_object(''from'', (%L::timestamptz at time zone ''Europe/London'')::date - 1, ''to'', (%L::timestamptz at time zone ''Europe/London'')::date + 1))', org, t0, t0), 'aal2');
  q := pg_temp.as_user(uo, format('select count(*) from public.timesheet_exports(%L, (%L::timestamptz at time zone ''Europe/London'')::date - 1, (%L::timestamptz at time zone ''Europe/London'')::date + 1)', loc, t0, t0), 'aal2')
    || left(pg_temp.as_user(um, format('select count(*) from public.timesheet_exports(%L, current_date - 1, current_date)', loc), 'aal2'), 9);
  if q = '2ERR:42501' then npass := npass + 1; else fails := fails || ('R4 already in a download ' || q); end if;
  q := pg_temp.as_user(uo, format('select public.reopen_timesheet_entry(%L, ''Wrong break'')', e4), 'aal2');
  select * into te from public.time_entries where id = e4;
  if q not like 'ERR%' and q <> '' and te.status = 'completed' and te.approved_at is null and te.approved_by is null then npass := npass + 1;
  else fails := fails || ('R5 reopened ' || q || ' ' || te.status); end if;
  if exists (select 1 from public.time_entry_reopenings r where r.entry_id = e4 and r.reason = 'Wrong break' and r.reopened_by = uo
             and r.break_minutes = 200 and r.clock_in_at = t0 + interval '4 hours 40 seconds' and r.clock_out_at = t0 + interval '8 hours'
             and r.approved_by = um and r.approved_at is not null and r.exported_at is not null) then npass := npass + 1;
  else fails := fails || 'R6 what was approved is kept'::text; end if;
  if exists (select 1 from public.notifications where recipient_id = uw and kind = 'time.reopened' and body = 'Wrong break') then npass := npass + 1;
  else fails := fails || 'R7 the person is told'::text; end if;
  -- The person and their manager see the record; others do not; nobody can write it.
  q := pg_temp.as_user(uw, format('select count(*) from public.time_entry_reopenings where entry_id = %L', e4))
    || pg_temp.as_user(um, format('select count(*) from public.time_entry_reopenings where entry_id = %L', e4))
    || pg_temp.as_user(ux, format('select count(*) from public.time_entry_reopenings where entry_id = %L', e4))
    || pg_temp.as_user(uz, format('select count(*) from public.time_entry_reopenings where entry_id = %L', e4))
    || left(pg_temp.as_user(uo, format('delete from public.time_entry_reopenings where entry_id = %L returning reason', e4), 'aal2'), 9)
    || left(pg_temp.as_user(uo, format('update public.time_entry_reopenings set reason = ''Other'' where entry_id = %L returning reason', e4), 'aal2'), 9);
  if q = '1100ERR:42501ERR:42501' then npass := npass + 1; else fails := fails || ('R8 who sees it ' || q); end if;
  -- Then it is corrected and approved again as usual.
  q := pg_temp.fix(um, e4, t0 + interval '4 hours', t0 + interval '7 hours', 30) || '|'
    || pg_temp.as_user(um, format('update public.time_entries set status = ''approved'' where id = %L returning status', e4)) || '|'
    || pg_temp.fix(uo, e4, t0 + interval '4 hours', t0 + interval '6 hours', 30);
  if q like 'completed|approved|ERR:P0001%approved and cannot be changed%' then npass := npass + 1; else fails := fails || ('R9 again ' || q); end if;
  -- Never your own.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status)
  values (org, loc, mo, t0, t0 + interval '3 hours', 'qr', 'approved') returning id into e5;
  q := pg_temp.as_user(uo, format('select public.reopen_timesheet_entry(%L, ''My own'')', e5), 'aal2');
  if q like 'ERR:P0001 Someone else%' then npass := npass + 1; else fails := fails || ('R10 own time ' || q); end if;

  if cardinality(fails) > 0 then
    raise exception 'TIME CORRECTIONS TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || ');
  end if;
  raise exception 'TIME CORRECTIONS TESTS PASSED (%/31)', npass;
end
$t$;

-- Taventra Hub · Key figures, the six-month reminder and one-to-one reminder (plan "HR: the 7 pillars", task 9).
-- Every check runs; the message lists all that fail. Self-rolling-back. success → "HR KEY FIGURES TESTS PASSED (9/9)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; kit uuid; bar uuid; q text; v text; npass int := 0; fails text[] := '{}'; who record;
  -- owner, general manager, two kitchen managers in one role, bar manager, HR for everybody, HR for the inn, Sam and Tom of the kitchen, owner of another business
  ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); uk2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uh uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  ma uuid; mg uuid; mk uuid; mk2 uuid; mb uuid; mh uuid; ms uuid; mt uuid; m uuid;
  d date := (now() at time zone 'Europe/London')::date;
  pos uuid; pos2 uuid; w text; t uuid; r uuid; n int; sk uuid;
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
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
  execute $f$
    create function pg_temp.try_as(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      begin
        r := pg_temp.as_user(p_uid, p_sql, p_aal);
        if r like 'ERR%' then return left(r, 9); end if;
        raise exception 'undo' using errcode = 'UU001';
      exception when sqlstate 'UU001' then return 'ok';
      end;
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'gr-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, ug, uk, uk2, ub, uh, ul, us, ut, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(ua, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'GR A', 'gr-a-' || sfx))::uuid;
  perform pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'GR B', 'gr-b-' || sfx));
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  delete from public.departments where organisation_id = org;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Kitchen', 'kitchen') returning id into kit;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Bar', 'bar') returning id into bar;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o.id, 'module', x.key, 'manual' from public.modules x, public.organisations o where x.status = 'available' and o.slug in ('gr-a-' || sfx, 'gr-b-' || sfx);
  insert into public.organisation_modules (organisation_id, module_key)
  select o.id, x.key from public.modules x, public.organisations o where x.status = 'available' and o.slug in ('gr-a-' || sfx, 'gr-b-' || sfx) on conflict do nothing;
  insert into public.roles (organisation_id, key, name) values (org, 'hr_inn', 'HR at the inn');
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r.id, 'hr.view' from public.roles r where r.organisation_id = org and r.key = 'hr_inn';
  for who in select * from (values (ug, 'general_manager', loc, null::uuid, 'Gail'), (uk, 'department_manager', loc, kit, 'Kim'), (uk2, 'department_manager', loc, kit, 'Kay'),
      (ub, 'department_manager', loc, bar, 'Bo'), (uh, 'hr_payroll', loc, null, 'Hana'), (ul, 'hr_inn', loc2, null, 'Lou'),
      (us, 'team_member', loc, kit, 'Sam'), (ut, 'team_member', loc, kit, 'Tom')) x(u, k, l, dp, n)
  loop
    insert into public.memberships (organisation_id, user_id, role_id, starts_on) select org, who.u, r.id, d - 100 from public.roles r where r.organisation_id = org and r.key = who.k returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary) values (org, m, who.l, who.dp, true);
    update public.profiles set full_name = who.n || ' Test' where id = who.u;
  end loop;
  update public.profiles set full_name = 'Ada Test' where id = ua;
  select max(id::text) filter (where user_id = ua), max(id::text) filter (where user_id = ug), max(id::text) filter (where user_id = uk), max(id::text) filter (where user_id = uk2), max(id::text) filter (where user_id = ub),
         max(id::text) filter (where user_id = uh), max(id::text) filter (where user_id = us), max(id::text) filter (where user_id = ut)
    into ma, mg, mk, mk2, mb, mh, ms, mt from public.memberships where organisation_id = org;

  delete from public.job_positions where organisation_id = org;
  insert into public.job_positions (organisation_id, name) values (org, 'Commis chef') returning id into pos;
  insert into public.job_positions (organisation_id, name) values (org, 'Porter') returning id into pos2;
  update public.employee_assignments set job_position_id = pos where membership_id = ms;
  update public.employee_assignments set job_position_id = pos2 where membership_id = mt;
  q := pg_temp.as_user(ua, format('select public.hr_save_setup(%L, 0, %L)', org, jsonb_build_object('one_to_one_every_weeks', 4, 'service_reminder_days', 30,
    'key_figures', jsonb_build_object(pos, '["checks_on_time", "procedures_read", "certificates_in_date", "issues_on_time", "bookings_served", "rooms_finished"]'::jsonb))));
  if q like 'ERR%' then raise exception 'set-up: %', q; end if;

  -- K2 nothing recorded: null ("No records"), never 0
  v := pg_temp.as_user(us, format('select public.hr_growing(%L) -> ''figures''', ms), 'aal1');
  if (select count(*) = 6 and bool_and(x -> 'of' = 'null' and x -> 'done' = 'null') from jsonb_array_elements(v::jsonb -> 'items') x) then npass := npass + 1; else fails := fails || ('K2 no records ' || v); end if;

  -- K3 a position that chose nothing, and somebody without a position: no figures at all
  if pg_temp.as_user(ut, format('select public.hr_growing(%L) -> ''figures''', mt), 'aal1') = 'null' and pg_temp.as_user(uk, format('select public.hr_growing(%L) -> ''figures''', mk)) = 'null' then npass := npass + 1; else fails := fails || 'K3 not chosen'::text; end if;

  -- K1 the counts, and the same answer for the person and the manager
  alter table public.checklist_runs disable trigger user;
  insert into public.checklist_templates (organisation_id, location_id, name, category, frequency, due_time) values (org, loc, 'Opening', 'opening', 'daily', '10:00') returning id into t;
  insert into public.checklist_template_versions (organisation_id, template_id, version_no) values (org, t, 1) returning id into r;
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date, is_scheduled, status, started_by, completed_by, completed_at)
  select org, loc, t, r, d - i, true, 'completed', us, us, ((d - i) + case when i = 3 then time '11:00' else time '09:00' end) at time zone 'Europe/London' from generate_series(1, 5) i
  union all select org, loc, t, r, d - 40, true, 'completed', us, us, ((d - 40) + time '09:00') at time zone 'Europe/London'
  union all select org, loc, t, r, d - 6, true, 'completed', us, ut, ((d - 6) + time '09:00') at time zone 'Europe/London';
  alter table public.checklist_runs enable trigger user;
  insert into public.certificates (organisation_id, membership_id, name, expires_on, created_by) values (org, ms, 'Food hygiene', d - 5, uk), (org, ms, 'Food hygiene', d + 300, uk), (org, ms, 'First aid', d - 5, uk);
  v := pg_temp.as_user(us, format('select public.hr_growing(%L) -> ''figures''', ms), 'aal1');
  w := pg_temp.as_user(uk, format('select public.hr_growing(%L) -> ''figures''', ms));
  select string_agg((x ->> 'key') || (x ->> 'done') || '/' || (x ->> 'of'), ',' order by i) into q from jsonb_array_elements(v::jsonb -> 'items') with ordinality y(x, i) where x -> 'of' <> 'null';
  if v = w and q = 'checks_on_time4/5,certificates_in_date1/2' and v::jsonb ->> 'position' = 'Commis chef' and (v::jsonb ->> 'to')::date - (v::jsonb ->> 'from')::date = 27 and v !~* 'sick|late|leave|average|rank|score' then npass := npass + 1;
  else fails := fails || ('K1 figures ' || q || v); end if;

  -- K1b a part of the app that is switched off gives no figure; HR gets none for somebody at work
  delete from public.organisation_modules where organisation_id = org and module_key in ('spa', 'housekeeping');
  v := pg_temp.as_user(us, format('select public.hr_growing(%L) -> ''figures''', ms), 'aal1');
  if v !~ 'bookings|rooms' and v ~ 'checks_on' and pg_temp.as_user(uh, format('select public.hr_growing(%L) -> ''figures''', ms)) = 'null' then npass := npass + 1; else fails := fails || ('K1b off ' || v); end if;

  -- K4 six months from the 31st: the last day of February, leap years too
  v := concat_ws(',', private.hr_six_months('2026-08-31'), private.hr_six_months('2027-08-31'), private.hr_six_months('2026-08-03'), coalesce(private.hr_six_months(null)::text, '-'));
  if v = '2027-02-28,2028-02-29,2027-02-03,-' then npass := npass + 1; else fails := fails || ('K4 ' || v); end if;

  -- K5 the reminder: the managers of the person only, in neutral words, gone after a talk, never about oneself, a leaver, or without a first day
  update public.memberships set starts_on = (d + 10 - interval '6 months')::date where id in (ms, mk);
  update public.memberships set starts_on = null where id = mt;
  w := format('select coalesce(string_agg(i.title || ''|'' || coalesce(i.detail, '''') || ''|'' || i.link, '';''), ''-'') from private.action_items_for(%L, array[''six_months_soon'']) i', org);
  perform set_config('request.jwt.claims', json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text, true); execute w into q;
  if q !~ ('^Sam Test reaches six months on ' || to_char(private.hr_six_months((d + 10 - interval '6 months')::date), 'DD/MM/YYYY') || '\|Have you talked about how it is going\?\|/staff/' || ms || '\?tab=growing$') then fails := fails || ('K5 words ' || q); else npass := npass + 1; end if;
  v := '';
  foreach t in array array[ub, us, ut, uh, uz] loop
    perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated', 'aal', 'aal2')::text, true); execute w into q; v := v || q;
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated', 'aal', 'aal1')::text, true); execute w into q; v := v || (q ~ 'Kim' and q ~ 'Sam')::text;
  update public.memberships set ends_on = d + 5 where id = ms;
  execute w into q; v := v || (q ~ 'Sam')::text;
  update public.memberships set ends_on = null where id = ms;
  perform pg_temp.as_user(uk, format('select public.hr_write_up(%L, null, ''one_to_one'', %L, ''Settling in well'')', ms, d));
  perform set_config('request.jwt.claims', json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text, true); execute w into q; v := v || q;
  delete from private.hr_access_log where organisation_id = org;
  if v = '-----truefalse-' then npass := npass + 1; else fails := fails || ('K5 who ' || v); end if;

  -- K6 one-to-ones due: a number, no names; an improvement plan doesn't count as one and changes nothing
  w := format('select coalesce(string_agg(i.title || ''|'' || i.link, '';''), ''-'') from private.action_items_for(%L, array[''one_to_one_due'']) i', org);
  update public.memberships set starts_on = case when id = mk2 then d else d - 100 end where id in (mt, mk, mk2);
  perform set_config('request.jwt.claims', json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text, true); execute w into v;
  perform pg_temp.as_user(uk, format('select public.hr_start_improvement(%L, ''Orders'', array[''Orders in by 10''], ''Two sessions'', %L)', mt, d + 30));
  perform set_config('request.jwt.claims', json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text, true); execute w into q; v := v || q;
  perform pg_temp.as_user(uk, format('select public.hr_plan_meeting(%L, ''one_to_one'', now() + interval ''2 days'')', mt));
  perform set_config('request.jwt.claims', json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text, true); execute w into q; v := v || q;
  if v = 'It is time for a one-to-one with 1 person|/staff/goalsIt is time for a one-to-one with 1 person|/staff/goals-' then npass := npass + 1; else fails := fails || ('K6 ' || v); end if;

  -- K7 the business switched both off
  update public.memberships set starts_on = (d + 10 - interval '6 months')::date where id = mt;
  update private.hr_settings set service_reminder = false, one_to_one_every_weeks = null where organisation_id = org;
  execute format('select count(*) from private.action_items_for(%L, array[''one_to_one_due'', ''six_months_soon''])', org) into n;
  if n = 0 and pg_temp.as_user(uk, format('select public.hr_growing(%L) -> ''six_months_on''', mt)) = 'null' then npass := npass + 1; else fails := fails || ('K7 off ' || n); end if;

  if cardinality(fails) > 0 then raise exception 'HR KEY FIGURES TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'HR KEY FIGURES TESTS PASSED (%/9)', npass;
end
$t$;

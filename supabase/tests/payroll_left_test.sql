-- Taventra Hub · Pay of somebody who was deleted: the missing rate can be added and payroll goes on (end-to-end check, 01/01/2027).
-- L1 hours without a rate stop payroll, also of a deleted person. L2 who may add the rate. L3 it is logged, and the hours are in the payroll figures.
-- L4 the same for somebody erased to "Former colleague". L5 a business where a second person agrees. L6–L11 the warning before deleting.
-- Every check runs; the message lists all that fail. Self-rolling-back. success → "PAYROLL LEFT TESTS PASSED (11/11)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  org uuid; loc uuid; ml uuid; me uuid; mk uuid; mn uuid; day date; r text; rq uuid; passed int := 0; fails text[] := '{}';
  checks text; export text;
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
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pl-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, uk, ul, ue, ux]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  update public.profiles set full_name = 'Lena Left' where id = ul;
  update public.profiles set full_name = 'Eddie Erased' where id = ue;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Left', 'pl-' || sfx, '{restaurant}', 'Site A'));
  perform pg_temp.as_user(ux, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Other', 'px-' || sfx, '{restaurant}', 'Site X'));
  select id into org from public.organisations where slug = 'pl-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o.id, 'module', m.key, 'manual' from public.modules m, public.organisations o where m.status = 'available' and o.slug in ('pl-' || sfx, 'px-' || sfx);
  insert into public.organisation_modules (organisation_id, module_key) select o.id, m from public.organisations o, unnest(array['staff', 'rota', 'time_attendance', 'hr_pay']) with ordinality m(m, i) where o.slug in ('pl-' || sfx, 'px-' || sfx) order by i on conflict do nothing;
  insert into public.memberships (organisation_id, user_id, role_id, starts_on) select org, x.u, r.id, current_date - 100
  from (values (ug, 'general_manager'), (uk, 'team_member'), (ul, 'team_member'), (ue, 'team_member')) x(u, k) join public.roles r on r.organisation_id = org and r.key = x.k;
  select id into mk from public.memberships where organisation_id = org and user_id = uk;
  select id into ml from public.memberships where organisation_id = org and user_id = ul;
  select id into me from public.memberships where organisation_id = org and user_id = ue;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id in (ug, uk, ul, ue) on conflict do nothing;
  day := private.org_today(org) - 5;
  -- 8 hours with no break: 480 minutes approved
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org, loc, x, (day + time '09:00') at time zone 'Europe/London', (day + time '17:00') at time zone 'Europe/London', 'manager', 'approved', 0 from unnest(array[ml, me]) x;
  checks := format('select string_agg(full_name || %L || check_key, %L order by full_name) from public.payroll_checks(%L, %L, %L) where severity = %L', ':', ',', org, day, day, 'block');

  -- L6 the warning says how many days and since when, L7 not to somebody who may not delete, or of another business, or without an account
  r := pg_temp.as_user(uo, format('select days || %L || first_day from public.hours_without_rate(%L)', '/', ml));
  if r = '1/' || day then passed := passed + 1; else fails := fails || ('L6 ' || r); end if;
  if pg_temp.as_user(uk, format('select days from public.hours_without_rate(%L)', ml)) like 'ERR:42501%'
     and pg_temp.as_user(ux, format('select days from public.hours_without_rate(%L)', ml)) like 'ERR:P0002%'
     and not has_function_privilege('anon', 'public.hours_without_rate(uuid)', 'execute') then passed := passed + 1; else fails := fails || 'L7'::text; end if;
  -- L8 nothing to say about somebody without hours
  r := pg_temp.as_user(uo, format('select days from public.hours_without_rate(%L)', mk));
  if r = '' then passed := passed + 1; else fails := fails || ('L8 ' || r); end if;

  -- L11 paid leave without a rate stops payroll too: leave taken on the day of the hours counts once, and leave that is still to come counts
  perform pg_temp.as_user(uo, format('select count(public.record_leave(%L, %L, t.id, d, d, 8)) from public.leave_types t, unnest(%L::date[]) d where t.organisation_id = %L and t.system_key = %L', org, ml, array[day, day - 1, day + 15], org, 'holiday'));
  select string_agg(leave_date::text, ',' order by leave_date) into export from private.paid_leave_days(org, day - 1, day + 15) where membership_id = ml;
  r := pg_temp.as_user(uo, format('select days || %L || first_day from public.hours_without_rate(%L)', '/', ml));
  if export = concat_ws(',', day - 1, day, day + 15) and r = '3/' || (day - 1) then passed := passed + 1; else fails := fails || format('L11 %s, leave %s', r, export); end if;
  delete from public.leave_requests where membership_id = ml;

  perform pg_temp.as_user(uo, format('select public.delete_member(%L, null)', ml));
  perform pg_temp.as_user(uo, format('select public.delete_member(%L, null)', me));
  -- L1
  r := pg_temp.as_user(uo, checks);
  if r = 'Eddie Erased:no_rate,Lena Left:no_rate' then passed := passed + 1; else fails := fails || ('L1 ' || r); end if;
  -- L2 not without two-step sign-in, without pay access, or from another business
  if pg_temp.as_user(uo, format('select public.pay_set_rate(%L, %L, 1500, %L)', ml, 'hourly', day), 'aal1') like 'ERR:42501%'
     and pg_temp.as_user(uk, format('select public.pay_set_rate(%L, %L, 1500, %L)', ml, 'hourly', day)) like 'ERR:42501%'
     and pg_temp.as_user(ux, format('select public.pay_set_rate(%L, %L, 1500, %L)', ml, 'hourly', day)) like 'ERR:42501%' then passed := passed + 1; else fails := fails || 'L2'::text; end if;
  -- L3
  r := pg_temp.as_user(uo, format('select public.pay_set_rate(%L, %L, 1500, %L)', ml, 'hourly', day));
  export := pg_temp.as_user(uo, format('select string_agg(full_name || %L || paid_minutes || %L || gross_pence, %L) from public.payroll_export(%L, %L, %L) where membership_id = %L', ' ', ' ', ',', org, day, day, ml));
  if r not like 'ERR%' and export = 'Lena Left 480 12000' and pg_temp.as_user(uo, checks) = 'Eddie Erased:no_rate'
     and exists (select 1 from private.hr_access_log l where l.membership_id = ml and l.action = 'set_pay' and l.actor_id = uo) then passed := passed + 1; else fails := fails || ('L3 ' || r || ' ' || export); end if;
  -- L9 the warning is for before: a deleted person is not found
  if pg_temp.as_user(uo, format('select days from public.hours_without_rate(%L)', ml)) like 'ERR:P0002%' then passed := passed + 1; else fails := fails || 'L9'::text; end if;

  -- L4 erased after ten years, and still no rate
  update public.deleted_members set retain_until = current_date - 1 where membership_id = me;
  perform private.purge_deleted_members();
  select m.id into mn from public.memberships m join public.profiles p on p.id = m.user_id where m.organisation_id = org and p.full_name = 'Former colleague';
  r := pg_temp.as_user(uo, checks);
  if mn is not null and not exists (select 1 from public.memberships where id = me) and r = 'Former colleague:no_rate' then
    r := pg_temp.as_user(uo, format('select public.pay_set_rate(%L, %L, 1400, %L)', mn, 'hourly', day));
    export := pg_temp.as_user(uo, format('select string_agg(full_name || %L || gross_pence, %L) from public.payroll_export(%L, %L, %L) where membership_id = %L', ' ', ',', org, day, day, mn));
    if r not like 'ERR%' and export = 'Former colleague 11200' and pg_temp.as_user(uo, checks) = '' then passed := passed + 1; else fails := fails || ('L4 ' || r || ' ' || export); end if;
  else fails := fails || ('L4 ' || coalesce(mn::text, 'nobody') || ' ' || r); end if;

  -- L5 a second person agrees: asked by one, decided by another
  delete from private.pay_rates where membership_id = ml;
  insert into private.hr_settings (organisation_id, pay_second_person) values (org, true) on conflict (organisation_id) do update set pay_second_person = true;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, m.role_id, p from public.memberships m, unnest(array['pay.manage', 'hr.approve']) p where m.organisation_id = org and m.user_id = ug on conflict do nothing;
  r := pg_temp.as_user(uo, format('select public.pay_ask(%L, %L, 1500, %L, %L, %L)', ml, 'rate', day, 'Last days worked', 'hourly'));
  if r like 'ERR%' then fails := fails || ('L5 ' || r);
  else
    rq := r::uuid;
    r := pg_temp.as_user(ug, format('select public.pay_decide(%L, 1, %L)', rq, 'approve'));
    if r not like 'ERR%' and pg_temp.as_user(uo, checks) = '' then passed := passed + 1; else fails := fails || ('L5 ' || r); end if;
  end if;

  -- L10 no pay in this business: no warning
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org, loc, mk, (day + time '09:00') at time zone 'Europe/London', (day + time '17:00') at time zone 'Europe/London', 'manager', 'approved', 0);
  r := pg_temp.as_user(uo, format('select days from public.hours_without_rate(%L)', mk));
  delete from public.organisation_modules where organisation_id = org and module_key = 'hr_pay';
  if r = '1' and pg_temp.as_user(uo, format('select days from public.hours_without_rate(%L)', mk)) = '' then passed := passed + 1; else fails := fails || ('L10 ' || r); end if;

  if cardinality(fails) > 0 then raise exception 'PAYROLL LEFT TESTS FAILED (%/11): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'PAYROLL LEFT TESTS PASSED (%/11)', passed;
end $t$;

-- F&B Hub · Stage H3c workforce tests: availability approval, opt-in birthdays and the
-- report functions (attendance, overtime, cost breakdown, pay changes, leavers), isolation.
-- Self-rolling-back. success → "WORKFORCE H3C TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; ma uuid; ms uuid; mt uuid;
  av1 uuid; av2 uuid; sh uuid; sh2 uuid; en uuid; n int; ok boolean; passed int := 0; rec record;
  c_a1 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  d date := (now() at time zone 'Europe/London')::date;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'wf-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, ut, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('WF Org A', 'wf-a-' || sfx, '{restaurant}', 'Site A');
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
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('WF Org B', 'wf-b-' || sfx, '{restaurant}', 'Site B');
  select id into loc_b from public.locations where organisation_id = org_b;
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
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota','time_attendance','hr_pay']) with ordinality m(m, i)
  order by i
  on conflict do nothing;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (us, 'team_member'), (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, ms, loc), (org_a, mt, loc);

  -- W1 Without the setting, availability is approved at once; with it, it waits and managers are told
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.availability (organisation_id, weekday) values (org_a, 1) returning id into av1;
  reset role;
  if (select status from public.availability where id = av1) <> 'approved' then
    raise exception 'WORKFORCE H3C TEST FAILED: W1 availability not approved without the setting';
  end if;
  insert into public.rota_settings (organisation_id, availability_needs_approval) values (org_a, true)
  on conflict (organisation_id) do update set availability_needs_approval = true;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.availability (organisation_id, weekday, start_time, end_time, starts_on, ends_on)
  values (org_a, 3, '09:00', '12:00', d, d + 30) returning id into av2;
  reset role;
  if (select status from public.availability where id = av2) <> 'pending' then
    raise exception 'WORKFORCE H3C TEST FAILED: W1 availability not pending';
  end if;
  select count(*) into n from public.notifications
    where organisation_id = org_a and recipient_id = ua and kind = 'availability.requested';
  if n <> 1 then raise exception 'WORKFORCE H3C TEST FAILED: W1 manager not notified (%)', n; end if;
  if has_column_privilege('authenticated', 'public.availability', 'status', 'update')
     or has_column_privilege('authenticated', 'public.availability', 'status', 'insert') then
    raise exception 'WORKFORCE H3C TEST FAILED: W1 clients can set the status';
  end if;
  passed := passed + 1;

  -- W2 Only a manager decides; not staff, not for their own; the person is told
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  ok := false;
  begin perform public.decide_availability(array[av2], true); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'WORKFORCE H3C TEST FAILED: W2 a team member decided availability'; end if;
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  ok := false;
  begin perform public.decide_availability(array[av2], true); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'WORKFORCE H3C TEST FAILED: W2 another organisation decided availability'; end if;
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  select public.decide_availability(array[av2, av1], false, 'Need cover on Wednesdays') into n;
  reset role;
  if n <> 1 or (select status from public.availability where id = av2) <> 'declined' then
    raise exception 'WORKFORCE H3C TEST FAILED: W2 decision not saved (%)', n;
  end if;
  select count(*) into n from public.notifications
    where organisation_id = org_a and recipient_id = us and kind = 'availability.decided';
  if n <> 1 then raise exception 'WORKFORCE H3C TEST FAILED: W2 person not told'; end if;
  passed := passed + 1;

  -- W3 Birthdays: only your own, day and month, impossible dates refused; colleagues only
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.birthdays (organisation_id, birth_day, birth_month) values (org_a, 14, 7);
  ok := false;
  begin insert into public.birthdays (organisation_id, birth_day, birth_month) values (org_a, 30, 2);
  exception when check_violation or unique_violation then ok := true; end;
  reset role;
  if not ok then raise exception 'WORKFORCE H3C TEST FAILED: W3 impossible date accepted'; end if;
  if (select membership_id from public.birthdays where organisation_id = org_a) <> ms then
    raise exception 'WORKFORCE H3C TEST FAILED: W3 birthday not tied to the person';
  end if;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.birthdays where organisation_id = org_a;
  delete from public.birthdays where membership_id = ms;
  reset role;
  if n <> 1 or not exists (select 1 from public.birthdays where membership_id = ms) then
    raise exception 'WORKFORCE H3C TEST FAILED: W3 colleague cannot see it, or removed it';
  end if;
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  select count(*) into n from public.birthdays where organisation_id = org_a;
  reset role;
  if n <> 0 then raise exception 'WORKFORCE H3C TEST FAILED: W3 another organisation sees birthdays'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  delete from public.birthdays where membership_id = ms;
  reset role;
  if exists (select 1 from public.birthdays where membership_id = ms) then
    raise exception 'WORKFORCE H3C TEST FAILED: W3 the person cannot remove their birthday';
  end if;
  passed := passed + 1;

  -- W4 Attendance: 20 minutes late counts; an unclocked shift is a no-show; staff cannot run it
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes)
  values (org_a, loc, ms, now() - interval '2 days 8 hours', now() - interval '2 days', 30) returning id into sh;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes)
  values (org_a, loc, ms, now() - interval '1 day 8 hours', now() - interval '1 day', 30) returning id into sh2;
  update public.shifts set status = 'published' where organisation_id = org_a and status = 'draft';
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at, method, status)
  values (org_a, loc, ms, sh, now() - interval '2 days 8 hours' + interval '20 minutes', now() - interval '2 days', 'manager', 'completed')
  returning id into en;
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  select * into rec from public.attendance_summary(loc, d - 7, d) where membership_id = ms;
  reset role;
  if rec.shifts <> 2 or rec.late_count <> 1 or rec.late_minutes <> 20 or rec.no_shows <> 1 then
    raise exception 'WORKFORCE H3C TEST FAILED: W4 attendance wrong (% % % %)', rec.shifts, rec.late_count, rec.late_minutes, rec.no_shows;
  end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.attendance_summary(loc, d - 7, d); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'WORKFORCE H3C TEST FAILED: W4 a team member ran the attendance report'; end if;
  passed := passed + 1;

  -- W5 Overtime: worked minutes per week (no breaks recorded → full span)
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  select coalesce(sum(worked_minutes), 0) into n from public.overtime_summary(loc, d - 7, d) where membership_id = ms;
  reset role;
  if n <> 460 then raise exception 'WORKFORCE H3C TEST FAILED: W5 worked minutes %', n; end if;
  passed := passed + 1;

  -- W6 Cost by property and pay changes need pay access with two-step sign-in; changes show the old rate
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from, created_at)
  values (org_a, ms, 'hourly', 1200, d - 30, now() - interval '1 hour'),
         (org_a, ms, 'hourly', 1300, d - 10, now());
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  ok := false;
  begin perform public.labour_cost_breakdown(org_a, d - 7, d); exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'WORKFORCE H3C TEST FAILED: W6 cost breakdown without two-step sign-in'; end if;
  ok := false;
  begin perform public.pay_rate_changes(org_a, d - 7, d); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'WORKFORCE H3C TEST FAILED: W6 pay changes without two-step sign-in'; end if;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select sum(cost_pence) into n from public.labour_cost_breakdown(org_a, d - 7, d) where location_id = loc;
  if n <> 9967 then reset role; raise exception 'WORKFORCE H3C TEST FAILED: W6 cost %', n; end if;
  select * into rec from public.pay_rate_changes(org_a, d - 7, d) where amount_pence = 1300;
  reset role;
  if rec.previous_pence is distinct from 1200 then
    raise exception 'WORKFORCE H3C TEST FAILED: W6 previous rate %', rec.previous_pence;
  end if;
  if not exists (select 1 from private.hr_access_log where organisation_id = org_a and detail ->> 'report' = 'pay_rate_changes') then
    raise exception 'WORKFORCE H3C TEST FAILED: W6 pay changes report not logged';
  end if;
  passed := passed + 1;

  -- W7 Leavers come from the audit trail; staff and other organisations cannot see them
  delete from public.memberships where id = mt;
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  select count(*) into n from public.team_leavers(org_a, d - 1, d + 1);
  reset role;
  if n <> 1 then raise exception 'WORKFORCE H3C TEST FAILED: W7 leaver not listed (%)', n; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.team_leavers(org_a, d - 1, d + 1); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'WORKFORCE H3C TEST FAILED: W7 team member listed leavers'; end if;
  passed := passed + 1;

  -- W8 Another organisation cannot run any report on organisation A
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  ok := true;
  begin perform public.attendance_summary(loc, d - 7, d); ok := false; exception when insufficient_privilege then null; end;
  begin perform public.overtime_summary(loc, d - 7, d); ok := false; exception when insufficient_privilege then null; end;
  begin perform public.labour_cost_breakdown(org_a, d - 7, d); ok := false; exception when insufficient_privilege then null; end;
  begin perform public.pay_rate_changes(org_a, d - 7, d); ok := false; exception when insufficient_privilege then null; end;
  begin perform public.team_leavers(org_a, d - 7, d); ok := false; exception when insufficient_privilege then null; end;
  reset role;
  if not ok then raise exception 'WORKFORCE H3C TEST FAILED: W8 another organisation ran a report'; end if;
  passed := passed + 1;

  raise exception 'WORKFORCE H3C TESTS PASSED (%/8)', passed;
end;
$t$;

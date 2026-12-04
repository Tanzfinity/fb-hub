-- Taventra Hub · start and end dates for people (04/12/2026).
-- Self-rolling-back. success → "EMPLOYMENT DATES TESTS PASSED". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  ux uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_z uuid; mg uuid; mt uuid; mx uuid; mo uuid; r text; ok boolean; passed int := 0;
  today date;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated')::text;
  c_g text := json_build_object('sub', ug, 'role', 'authenticated')::text;
  c_z text := json_build_object('sub', uz, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ed-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ut, ux, uz]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('ED Org', 'ed-' || sfx, '{restaurant}', 'Site A');
  perform set_config('request.jwt.claims', c_z, true);
  select id into org_z from public.create_organisation('ED Other', 'edz-' || sfx, '{restaurant}', 'Site Z');
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (ug, 'general_manager'), (ut, 'team_member'), (ux, 'admin')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mg from public.memberships where organisation_id = org_a and user_id = ug;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mx from public.memberships where organisation_id = org_a and user_id = ux;
  select id into mo from public.memberships where organisation_id = org_a and user_id = uo;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, m, l.id from unnest(array[mg, mt, mx]) m, public.locations l where l.organisation_id = org_a;
  today := private.org_today(org_a);

  -- E1 New people get today's start date
  if (select starts_on from public.memberships where id = mt) is distinct from today then
    raise exception 'EMPLOYMENT DATES TEST FAILED: E1 default start date';
  end if;
  passed := passed + 1;

  -- E2 A future end date keeps access until after the last day
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  select public.set_member_dates(mt, today - 30, today + 7) into r;
  if r <> 'leaving' or (select status from public.memberships where id = mt) <> 'active' then
    reset role; raise exception 'EMPLOYMENT DATES TEST FAILED: E2 future end (%)', r;
  end if;
  passed := passed + 1;

  -- E3 End now: access ends at once, the person is kept
  select public.set_member_dates(mt, today - 30, null, true) into r;
  if r <> 'ended' or not exists (select 1 from public.memberships
       where id = mt and status = 'suspended' and ends_on = today and deleted_at is null) then
    reset role; raise exception 'EMPLOYMENT DATES TEST FAILED: E3 end now (%)', r;
  end if;
  passed := passed + 1;

  -- E4 Reactivate clears the end date and can set a new start
  perform public.reactivate_member(mt, today);
  if not exists (select 1 from public.memberships
       where id = mt and status = 'active' and ends_on is null and starts_on = today) then
    reset role; raise exception 'EMPLOYMENT DATES TEST FAILED: E4 reactivate';
  end if;
  passed := passed + 1;

  -- E5 No dates on yourself, on someone more senior, or in another business; end before start refused
  ok := false;
  begin perform public.set_member_dates(mg, today, today, true); exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'EMPLOYMENT DATES TEST FAILED: E5 own end date'; end if;
  ok := false;
  begin perform public.set_member_dates(mx, today, today, true); exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'EMPLOYMENT DATES TEST FAILED: E5 senior person ended'; end if;
  ok := false;
  begin perform public.set_member_dates(mt, today, today - 1); exception when invalid_parameter_value then ok := true; end;
  if not ok then reset role; raise exception 'EMPLOYMENT DATES TEST FAILED: E5 end before start'; end if;
  perform set_config('request.jwt.claims', c_z, true);
  ok := false;
  begin perform public.set_member_dates(mt, today, today, true); exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'EMPLOYMENT DATES TEST FAILED: E5 other business'; end if;
  passed := passed + 1;

  -- E6 The dates can't be written directly
  perform set_config('request.jwt.claims', c_o, true);
  ok := false;
  begin update public.memberships set ends_on = today where id = mt; exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'EMPLOYMENT DATES TEST FAILED: E6 direct write'; end if;
  passed := passed + 1;

  -- E7 The last owner can't be given an end date (by an admin)
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  ok := false;
  begin perform public.set_member_dates(mo, today - 1, today + 3); exception when others then ok := true; end;
  if not ok then reset role; raise exception 'EMPLOYMENT DATES TEST FAILED: E7 last owner end date'; end if;
  reset role;
  passed := passed + 1;

  -- E8 The hourly job ends access after the last day; the old Reactivate button clears it
  update public.memberships set starts_on = today - 10, ends_on = today - 1 where id = mt;
  perform private.end_due_memberships();
  if (select status from public.memberships where id = mt) <> 'suspended' then
    raise exception 'EMPLOYMENT DATES TEST FAILED: E8 job did not end access';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  update public.memberships set status = 'active' where id = mt;
  reset role;
  if (select ends_on from public.memberships where id = mt) is not null then
    raise exception 'EMPLOYMENT DATES TEST FAILED: E8 reactivate kept a past end date';
  end if;
  passed := passed + 1;

  -- E9 Staff profile start date stays in step
  insert into public.staff_profiles (membership_id, organisation_id, start_date) values (mt, org_a, today - 100);
  if (select starts_on from public.memberships where id = mt) <> today - 100 then
    raise exception 'EMPLOYMENT DATES TEST FAILED: E9 staff start not synced';
  end if;
  passed := passed + 1;

  raise exception 'EMPLOYMENT DATES TESTS PASSED (%/9)', passed;
end;
$t$;
